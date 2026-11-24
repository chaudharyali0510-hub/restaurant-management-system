require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const Category = require('../models/Category');
const MenuItem = require('../models/MenuItem');
const Settings = require('../models/Settings');

async function seed() {
  await Settings.get();
  const email = (process.env.ADMIN_EMAIL || 'admin@restaurant.local').toLowerCase();
  if (!(await User.exists({ email }))) {
    await User.create({ name: 'Admin', email, password: process.env.ADMIN_PASSWORD || 'ChangeMe123!', role: 'admin' });
    console.log(`Created admin ${email}`);
  }
  if (process.argv.includes('--sample') || seed.sample) {
    if ((await Category.countDocuments()) === 0) {
      const [mains, drinks] = await Category.create([{ name: 'Mains', sortOrder: 1 }, { name: 'Drinks', sortOrder: 2 }]);
      await MenuItem.create([
        { name: 'Chicken Karahi', description: 'Slow-cooked with tomatoes and spices', price: 1800, category: mains._id },
        { name: 'Beef Burger', description: 'Grilled patty, cheese, fries', price: 950, category: mains._id },
        { name: 'Mint Lemonade', description: 'Fresh and cold', price: 250, category: drinks._id },
      ]);
      console.log('Sample menu created');
    }
  }
}

module.exports = seed;

if (require.main === module) {
  mongoose
    .connect(process.env.MONGODB_URI)
    .then(seed)
    .then(() => mongoose.disconnect())
    .catch((e) => {
      console.error(e.message);
      process.exit(1);
    });
}
