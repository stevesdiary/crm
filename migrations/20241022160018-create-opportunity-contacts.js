'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('opportunity_contacts', {
      opportunity_id: {
        type: Sequelize.STRING,
        primaryKey: true,
        allowNull: false,
        references: {
          model: 'opportunities',
          key: 'id'
        },
        onDelete: 'CASCADE'
      },
      contact_id: {
        type: Sequelize.STRING,
        primaryKey: true,
        allowNull: false,
        references: {
          model: 'contacts',
          key: 'id'
        },
        onDelete: 'CASCADE'
      }
    });

    await queryInterface.addIndex('opportunity_contacts', ['opportunity_id']);
    await queryInterface.addIndex('opportunity_contacts', ['contact_id']);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('opportunity_contacts');
  }
};