import bcrypt from 'bcryptjs';
import { io, Socket } from 'socket.io-client';
import { WebsocketGateway } from '../../src/websocket/websocket.gateway';
import { bootApp, TestApp } from './support/app';
import { Api, makeApi, uuid0 } from './support/http';
import { createWorld, nextIp, Session, World } from './support/world';

/* eslint-disable @typescript-eslint/no-explicit-any */
describe('Chat: REST and WebSocket access control', () => {
  let t: TestApp;
  let api: Api;
  let w: World;
  let carol: Session; // same tenant, not in the conversation
  let convo: any;
  const sockets: Socket[] = [];

  const connect = (token?: string) =>
    new Promise<Socket>((resolve, reject) => {
      const s = io(t.url, { auth: token ? { token } : {}, transports: ['websocket'], reconnection: false, forceNew: true });
      sockets.push(s);
      s.on('connect', () => resolve(s));
      s.on('connect_error', (e) => reject(e));
    });
  const emit = (s: Socket, ev: string, data: unknown) => new Promise<any>((resolve) => s.emit(ev, data, resolve));

  beforeAll(async () => {
    t = await bootApp();
    api = makeApi(t.url, nextIp());
    w = await createWorld(t.prisma, api);
    await t.prisma.user.create({
      data: { email: 'carol@acme.test', name: 'Carol', role: 'viewer', tenantId: w.acme.id, emailVerified: true, password: await bcrypt.hash(w.password, 4) },
    });
    carol = await w.login('carol@acme.test', w.acme.domain);
  });
  afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await t.close();
  });

  describe('REST', () => {
    it('creates a conversation without leaking password hashes', async () => {
      const r = await api.post('/api/v1/chat/conversations', w.admin.token, { participantIds: [w.viewer.user.id], type: 'direct' });
      expect(r.status).toBe(201);
      convo = r.body;
      expect(r.body.participants).toHaveLength(2);
      expect(JSON.stringify(r.body)).not.toMatch(/password|\$argon2|\$2[aby]\$/);
    });

    it('refuses participants from another tenant or unknown users', async () => {
      expect((await api.post('/api/v1/chat/conversations', w.admin.token, { participantIds: [w.outsider.user.id] })).status).toBe(400);
      expect((await api.post('/api/v1/chat/conversations', w.admin.token, { participantIds: [uuid0] })).status).toBe(400);
      expect((await api.post('/api/v1/chat/conversations', w.admin.token, { participantIds: [w.viewer.user.id, carol.user.id], type: 'direct' })).status).toBe(400);
    });

    it('only participants can read messages, and senders are public-safe', async () => {
      const ws = await connect(w.admin.token);
      await emit(ws, 'joinRoom', { conversationId: convo.id });
      await emit(ws, 'sendMessage', { conversationId: convo.id, content: 'hello' });
      const ok = await api.get(`/api/v1/chat/conversations/${convo.id}/messages`, w.viewer.token);
      expect(ok.status).toBe(200);
      expect(ok.body).toHaveLength(1);
      expect(JSON.stringify(ok.body)).not.toMatch(/password|\$argon2/);
      expect((await api.get(`/api/v1/chat/conversations/${convo.id}/messages`, carol.token)).status).toBe(403);
      expect((await api.get(`/api/v1/chat/conversations/${convo.id}/messages`, w.outsider.token)).status).toBe(403);
    });
  });

  describe('WebSocket', () => {
    it('refuses connections without a valid token', async () => {
      await expect(connect()).rejects.toThrow(/Unauthorized/);
      await expect(connect('not.a.jwt')).rejects.toThrow(/Unauthorized/);
    });

    it('uses the authenticated identity, ignoring spoofed sender and tenant', async () => {
      const sock = await connect(w.viewer.token);
      expect((await emit(sock, 'joinRoom', { conversationId: convo.id })).ok).toBe(true);
      const msg = await emit(sock, 'sendMessage', {
        conversationId: convo.id, content: 'as myself', senderId: w.admin.user.id, tenantId: w.other.id,
      });
      expect(msg.senderId).toBe(w.viewer.user.id);
      expect(msg.tenantId).toBe(w.acme.id);
      expect(JSON.stringify(msg)).not.toMatch(/password|\$argon2/);
    });

    it('does not let non-participants join, post or eavesdrop', async () => {
      const mallory = await connect(carol.token);
      expect((await emit(mallory, 'joinRoom', { conversationId: convo.id })).error).toBeTruthy();
      expect((await emit(mallory, 'sendMessage', { conversationId: convo.id, content: 'let me in' })).error).toBeTruthy();

      const outsider = await connect(w.outsider.token);
      expect((await emit(outsider, 'joinRoom', { conversationId: convo.id })).error).toBeTruthy();

      const heard: unknown[] = [];
      mallory.on('newMessage', (m) => heard.push(m));
      const alice = await connect(w.admin.token);
      await emit(alice, 'joinRoom', { conversationId: convo.id });
      await emit(alice, 'sendMessage', { conversationId: convo.id, content: 'private' });
      await new Promise((r) => setTimeout(r, 300));
      expect(heard).toHaveLength(0);
    });

    it('delivers messages to participants in the room and rejects empty or oversized text', async () => {
      const a = await connect(w.admin.token);
      const b = await connect(w.viewer.token);
      await emit(a, 'joinRoom', { conversationId: convo.id });
      await emit(b, 'joinRoom', { conversationId: convo.id });
      const got = new Promise<any>((resolve) => b.once('newMessage', resolve));
      await emit(a, 'sendMessage', { conversationId: convo.id, content: 'ping' });
      expect((await got).content).toBe('ping');
      expect((await emit(a, 'sendMessage', { conversationId: convo.id, content: '   ' })).error).toBeTruthy();
      expect((await emit(a, 'sendMessage', { conversationId: convo.id, content: 'x'.repeat(5001) })).error).toBeTruthy();
    });

    it('pushes tenant notifications only to that tenant, whatever rooms a client asks for', async () => {
      const mine = await connect(w.admin.token);
      const theirs = await connect(w.outsider.token);
      const heardMine: unknown[] = [];
      const heardTheirs: unknown[] = [];
      mine.on('notification', (n) => heardMine.push(n));
      theirs.on('notification', (n) => heardTheirs.push(n));
      // A client trying to subscribe to another tenant's room has no effect
      theirs.emit('join-tenant', w.acme.id);
      await new Promise((r) => setTimeout(r, 200));
      t.app.get(WebsocketGateway).emitNotification(w.acme.id, { title: 'for acme' });
      await new Promise((r) => setTimeout(r, 300));
      expect(heardMine).toHaveLength(1);
      expect(heardTheirs).toHaveLength(0);
    });
  });
});
