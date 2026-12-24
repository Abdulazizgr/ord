import { seedRealMenu } from './seed-real-menu';

seedRealMenu()
  .then(() => {
    console.log('✅ Nitsuh real menu seed completed.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('❌ Error during Nitsuh real menu seed:', err);
    process.exit(1);
  });
