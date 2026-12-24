import { seedRealMenu } from './seed-real-menu';

seedRealMenu()
  .then(() => {
    console.log('✅ 5G Chicken real menu seed completed.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('❌ Error during 5G Chicken real menu seed:', err);
    process.exit(1);
  });
