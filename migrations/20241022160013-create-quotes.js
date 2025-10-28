'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('quotes', {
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
      opportunity_id: {
        type: Sequelize.STRING,
        allowNull: false,
        references: {
          model: 'opportunities',
          key: 'id'
        }
      },
      quote_number: {
        type: Sequelize.STRING,
        allowNull: false
      },
      status: {
        type: Sequelize.ENUM('Draft', 'Sent', 'Accepted', 'Rejected', 'Expired'),
        allowNull: false,
        defaultValue: 'Draft'
      },
      total_amount: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      currency: {
        type: Sequelize.STRING,
        allowNull: false,
        defaultValue: 'USD'
      },
      valid_until: {
        type: Sequelize.DATE,
        allowNull: true
      },
      notes: {
        type: Sequelize.TEXT,
        allowNull: true
      },
      created_by: {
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

    await queryInterface.addIndex('quotes', ['tenant_id']);
    await queryInterface.addIndex('quotes', ['opportunity_id']);
    await queryInterface.addIndex('quotes', ['quote_number']);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('quotes');
  }
};