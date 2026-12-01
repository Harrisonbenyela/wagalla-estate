// OPTIONAL sample listings so you can see the website working before real owners sign up.
//   npm run db:demo          add sample houses + land
//   npm run db:demo-clear    remove ALL sample data (do this before going live)
// Sample data belongs to fake owners whose email ends in @demo.wagalla.test.
require('../lib/env');
const crypto = require('crypto');
const { pool, one, q, tx } = require('../lib/db');
const { hashPassword } = require('../lib/auth');

const DEMO = '%@demo.wagalla.test';
const U = (id) => `https://images.unsplash.com/${id}?w=1200&q=75`;

const HOUSES = [
  { title: 'Modern 4-Bedroom Villa with Garden', category: 'villa', price: 180000, period: 'month', beds: 4, baths: 3, area: 280, hood: 'Bastos', featured: true,
    desc: 'Stunning villa in the heart of Bastos with a landscaped garden, covered parking and 24/7 security. Spacious open-plan living area, fitted kitchen and a master suite with dressing room. Ideal for families and expatriates.',
    amenities: ['Parking', 'Garden', 'Security guard', 'Generator', 'Water tank', 'Air conditioning'],
    imgs: [['photo-1570129477492-45c003edd2be', 'front'], ['photo-1600047509807-ba8f99d2cdde', 'back'], ['photo-1560185893-a55cbc8c57e8', 'living_room'], ['photo-1586023492125-27b2c045efd7', 'bedroom']] },
  { title: 'Cozy 3-Bedroom Family Home', category: 'house_rent', price: 95000, period: 'month', beds: 3, baths: 2, area: 160, hood: 'Biyem-Assi',
    desc: 'Well-maintained family home close to schools, markets and public transport. Enclosed courtyard with parking for two cars, tiled floors throughout and a reliable water supply.',
    amenities: ['Parking', 'Security guard', 'Water tank'],
    imgs: [['photo-1512917774080-9991f1c4c750', 'front'], ['photo-1484154218962-a197022b5858', 'kitchen']] },
  { title: 'Modern Studio Apartment', category: 'studio', price: 45000, period: 'month', beds: 0, baths: 1, area: 52, hood: 'Omnisports',
    desc: 'Bright furnished studio ideal for a young professional. Minutes from the stadium and major roads, with fast Wi-Fi already installed and a backup generator for the building.',
    amenities: ['Wi-Fi included', 'Furnished', 'Generator'],
    imgs: [['photo-1416331108676-a22ccb276e35', 'front']] },
  { title: 'Duplex with Private Terrace', category: 'duplex', price: 130000, period: 'month', beds: 3, baths: 2, area: 200, hood: 'Mvog-Ada', featured: true,
    desc: 'Elegant duplex with a large private terrace and open views. Three en-suite bedrooms upstairs, a spacious lounge and dining area downstairs, and a secure gated compound.',
    amenities: ['Parking', 'Security guard', 'Air conditioning', 'Water tank'],
    imgs: [['photo-1588880331179-bc9b93a8cb5e', 'front'], ['photo-1600585154340-be6161a56a0c', 'living_room']] },
  { title: 'Residence Le Palmier - Guest House', category: 'guest_house', price: 25000, period: 'night', beds: 12, baths: 12, area: 600, hood: 'Mvan',
    desc: 'Comfortable guest house with 12 air-conditioned rooms, an on-site restaurant, free Wi-Fi and 24-hour security. Popular with business travellers and visitors flying in through the nearby airport.',
    amenities: ['Wi-Fi included', 'Restaurant', 'Security guard', 'Parking', 'Air conditioning'],
    imgs: [['photo-1564013799919-ab600027ffc6', 'front']] },
  { title: 'Eco-Friendly Solar Family Residence', category: 'house_rent', price: 115000, period: 'month', beds: 3, baths: 2, area: 180, hood: 'Nlongkak', eco: true,
    desc: 'Energy-efficient home powered by rooftop solar panels with a rainwater harvesting tank. Natural cross-ventilation keeps it cool, and the garden is planted with fruit trees.',
    amenities: ['Garden', 'Solar power', 'Water tank', 'Security guard'],
    imgs: [['photo-1600607687939-ce8a6c25118c', 'front']] },
];

const LANDS = [
  { title: 'Prime Corner Plot', price: 45000000, area: 800, use: 'residential', hood: 'Bastos', doc: 'Titre Foncier', neg: 'no', featured: true,
    desc: 'Exceptional corner plot in a prestigious area. Flat terrain, fully fenced, with road access on two sides and a clear land title. Ready for villa construction or commercial development.',
    imgs: ['photo-1500382017468-9049fed747ef'] },
  { title: 'Spacious Residential Plot', price: 18000000, area: 1200, use: 'residential', hood: 'Mendong', doc: 'Attestation de Possession', neg: 'yes',
    desc: 'Large flat plot in a quiet residential area with good road access and running water nearby. Perfect for building a family home with room for a garden.',
    imgs: ['photo-1506905925346-21bda4d32df4'] },
  { title: 'Commercial Plot on the Airport Road', price: 30000000, area: 2000, use: 'commercial', hood: 'Mvan', doc: 'Titre Foncier', neg: 'slightly',
    desc: 'Highly visible commercial plot facing the main airport road - suited to a hotel, warehouse or showroom. Electricity and water lines run along the frontage.',
    imgs: ['photo-1482938289607-e9573fc25ebb'] },
  { title: 'Compact Plot in a Central Location', price: 12600000, area: 450, use: 'residential', hood: 'Nlongkak', doc: 'Titre Foncier', neg: 'yes',
    desc: 'Rare central plot within walking distance of shops, schools and public transport. Gently sloping, with all utilities available at the roadside.',
    imgs: ['photo-1464822759023-fed622ff2c3b'] },
];

async function clear() {
  await tx(async (t) => {
    await t.q(`DELETE FROM listing_images WHERE (listing_type='property' AND listing_id IN (SELECT id FROM properties WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)))
                                              OR (listing_type='land' AND listing_id IN (SELECT id FROM lands WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)))`, [DEMO]);
    await t.q(`DELETE FROM commissions WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)`, [DEMO]);
    const del = await t.q(`DELETE FROM users WHERE email LIKE $1 RETURNING id`, [DEMO]);
    console.log(`[ok] Removed demo data (${del.length} demo owners and all their listings).`);
  });
}

async function seed() {
  if ((await one(`SELECT count(*) AS n FROM users WHERE email LIKE $1`, [DEMO])).n) {
    console.log('Demo data is already there. Run "npm run db:demo-clear" first if you want to recreate it.');
    return;
  }
  const hash = await hashPassword(crypto.randomBytes(24).toString('hex')); // nobody can log in as a demo owner
  const owners = [];
  for (const [first, last, n] of [['Demo', 'Owner One', 1], ['Demo', 'Owner Two', 2]]) {
    owners.push((await one(
      `INSERT INTO users (first_name,last_name,email,phone,password_hash,role,is_verified,agreed_terms,agreed_at)
       VALUES ($1,$2,$3,'+237600000000',$4,'owner',true,true,now()) RETURNING id`,
      [first, last, `owner${n}@demo.wagalla.test`, hash])).id);
  }
  let i = 0;
  for (const h of HOUSES) {
    const row = await one(
      `INSERT INTO properties (owner_id,title,description,category,price,price_period,bedrooms,bathrooms,area_sqm,neighbourhood,amenities,is_eco,is_featured,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'active') RETURNING id`,
      [owners[i++ % 2], h.title, h.desc, h.category, h.price, h.period, h.beds, h.baths, h.area, h.hood, h.amenities, !!h.eco, !!h.featured]);
    let o = 0;
    for (const [img, label] of h.imgs) await q(`INSERT INTO listing_images (listing_type,listing_id,label,is_primary,sort_order,url) VALUES ('property',$1,$2,$3,$4,$5)`, [row.id, label, o === 0, o++, U(img)]);
  }
  for (const l of LANDS) {
    const row = await one(
      `INSERT INTO lands (owner_id,title,description,asking_price,negotiable,area_sqm,land_use,neighbourhood,document_type,is_featured,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'active') RETURNING id`,
      [owners[i++ % 2], l.title, l.desc, l.price, l.neg, l.area, l.use, l.hood, l.doc, !!l.featured]);
    let o = 0;
    for (const img of l.imgs) await q(`INSERT INTO listing_images (listing_type,listing_id,label,is_primary,sort_order,url) VALUES ('land',$1,'Plot overview',$2,$3,$4)`, [row.id, o === 0, o++, U(img)]);
  }
  console.log(`[ok] Added ${HOUSES.length} sample houses and ${LANDS.length} sample plots of land.`);
  console.log('     Remove them any time with:  npm run db:demo-clear');
}

(async () => {
  try { process.argv.includes('--clear') ? await clear() : await seed(); }
  catch (e) { console.error('[X]', e.message); process.exitCode = 1; }
  finally { await pool.end(); }
})();
