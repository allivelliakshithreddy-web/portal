#!/usr/bin/env node
const { seedDatabase } = require('../src/db/seed');
const { closeDb } = require('../src/db/database');

seedDatabase()
  .then(() => {
    console.log('Seed completed successfully.');
    closeDb();
  })
  .catch((err) => {
    console.error('Seed failed:', err);
    closeDb();
    process.exit(1);
  });
