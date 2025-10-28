'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('communications', {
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
      contact_id: {
        type: Sequelize.STRING,
        allowNull: false,
        references: {
          model: 'contacts',
          key: 'id'
        }
      },
      type: {
        type: Sequelize.ENUM('email', 'phone', 'sms', 'meeting'),
        allowNull: false
      },
      direction: {
        type: Sequelize.ENUM('inbound', 'outbound'),
        allowNull: false
      },
      subject: {
        type: Sequelize.STRING,
        allowNull: true
      },
      content: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      duration: {
        type: Sequelize.INTEGER,
        allowNull: true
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

    await queryInterface.addIndex('communications', ['tenant_id']);
    await queryInterface.addIndex('communications', ['contact_id']);
    await queryInterface.addIndex('communications', ['user_id']);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('communications');
  }
};