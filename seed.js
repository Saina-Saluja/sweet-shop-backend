const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');
const db = new sqlite3.Database('./sweetshop.db');

console.log('🔄 Creating admin user...');

bcrypt.hash('123456', 10).then(hashed => {
  db.serialize(() => {
    // Delete old admin
    db.run('DELETE FROM users WHERE username="admin"');
    
    // Create new admin
    db.run('INSERT INTO users (username, password, role) VALUES (?, ?, ?)', 
      ['admin', hashed, 'admin'], 
      function(err) {
        console.log(`✅ Admin created! ID: ${this.lastID}`);
      }
    );
  });
  
  // Add sweets data
  db.serialize(() => {
    db.run(`INSERT OR IGNORE INTO sweets (id, name, category, price, quantity) VALUES 
      (1, 'Chocolate', 'Candy', 20, 10),
      (2, 'Gummy Bears', 'Gummy', 15, 5),
      (3, 'Lollipop', 'Candy', 10, 8)`);
  });
  
  console.log('✅ 3 Sweets added!');
  console.log('🎉 Login: admin / 123456');
  db.close();
});
