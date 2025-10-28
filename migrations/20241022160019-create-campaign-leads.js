'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable('campaign_leads', {
      campaign_id: {
        type: Sequelize.STRING,
        primaryKey: true,
        allowNull: false,
        references: {
          model: 'campaigns',
          key: 'id'
        },
        onDelete: 'CASCADE'
      },
      lead_id: {
        type: Sequelize.STRING,
        primaryKey: true,
        allowNull: false,
        references: {
          model: 'leads',
          key: 'id'
        },
        onDelete: 'CASCADE'
      }
    });

    await queryInterface.addIndex('campaign_leads', ['campaign_id']);
    await queryInterface.addIndex('campaign_leads', ['lead_id']);
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.dropTable('campaign_leads');
  }
};