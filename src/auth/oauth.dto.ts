import { IsArray, IsOptional, IsString, MaxLength, MinLength, ArrayMaxSize } from 'class-validator';

export class OAuthLoginDto {
  /** OIDC ID token (JWT) returned by Google Identity Services or MSAL. */
  @IsString()
  @MinLength(20)
  @MaxLength(8192)
  idToken!: string;

  /** Workspace (tenant) domain the user is signing in to. */
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  tenantDomain!: string;

  /** If the client sent a nonce to the provider, it must match the token claim. */
  @IsOptional()
  @IsString()
  @MaxLength(256)
  nonce?: string;
}

export class OAuthLinkDto {
  @IsString()
  @MinLength(20)
  @MaxLength(8192)
  idToken!: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  nonce?: string;
}

export class SsoSettingsDto {
  /** Email domains allowed to self-provision on first SSO sign-in, e.g. ["acme.com"]. */
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(255, { each: true })
  allowedDomains!: string[];

  @IsOptional()
  @IsString()
  defaultRole?: string;
}
