'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('reminders', {
      id: {
        type: Sequelize.STRING,
        primaryKey: true,
        allowNull: false
      },
      tenant_id: {
        type: Sequelize.STRING,
        allowNull: false,
        references: {
          model: 'tenants',
          key: 'id'
        }
      },
      task_id: {
        type: Sequelize.STRING,
        allowNull: false,
        references: {
          model: 'tasks',
          key: 'id'
        }
      },
      remind_at: {
        type: Sequelize.DATE,
        allowNull: false
      },
      message: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      sent: {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      user_id: {
        type: Sequelize.STRING,
        allowNull: false,
        references: {
          model: 'users',
          key: 'id'
        }
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.NOW
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.NOW
      }
    });

    await queryInterface.addIndex('reminders', ['tenant_id']);
    await queryInterface.addIndex('reminders', ['task_id']);
    await queryInterface.addIndex('reminders', ['remind_at']);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('reminders');
  }
};