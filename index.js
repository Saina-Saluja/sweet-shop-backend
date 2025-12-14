const express = require("express");
const sqlite3 = require("sqlite3").verbose();
const jwt = require("jsonwebtoken");
const bcrypt = require("bcrypt");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json());

const SECRET = "sweet_secret_key";

// DB
const db = new sqlite3.Database("./sweetshop.db");

// TABLES
db.run(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE,
  password TEXT,
  role TEXT
)`);

db.run(`
CREATE TABLE IF NOT EXISTS sweets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT,
  category TEXT,
  price INTEGER,
  quantity INTEGER
)`);

// SEED DATA (Auto admin + sweets)
db.serialize(() => {
  // Admin user
  bcrypt.hash('123456', 10).then(hashed => {
    db.run('INSERT OR REPLACE INTO users (username, password, role) VALUES (?, ?, ?)', 
      ['admin', hashed, 'admin'], 
      () => console.log('✅ Admin created: admin/123456')
    );
  });
  
  // Sweets data
  db.run(`INSERT OR IGNORE INTO sweets (id, name, category, price, quantity) VALUES 
    (1, 'Chocolate', 'Candy', 20, 10),
    (2, 'Gummy Bears', 'Gummy', 15, 5),
    (3, 'Lollipop', 'Candy', 10, 8)`);
  console.log('✅ 3 Sweets added!');
});

// DEBUG ROUTE
app.get('/api/debug/users', (req, res) => {
  db.all("SELECT id, username, role FROM users", (err, rows) => {
    res.json(rows);
  });
});

// ================= AUTH =================
app.post("/api/auth/register", async (req, res) => {
  console.log('Register:', req.body.username);
  const { username, password, role } = req.body;
  const hashed = await bcrypt.hash(password, 10);

  db.run(
    "INSERT INTO users (username, password, role) VALUES (?,?,?)",
    [username, hashed, role || "user"],
    (err) => {
      if (err) return res.status(400).json({ error: "User exists" });
      res.json({ message: "Registered" });
    }
  );
});

app.post("/api/auth/login", (req, res) => {
  console.log('🔍 Login attempt:', req.body.username);
  const { username, password } = req.body;

  db.get("SELECT * FROM users WHERE username=?", [username], async (err, user) => {
    if (!user) {
      console.log('❌ User not found:', username);
      return res.status(401).json({ error: "Invalid user" });
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      console.log('❌ Wrong password for:', username);
      return res.status(401).json({ error: "Wrong password" });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role },
      SECRET,
      { expiresIn: "1h" }
    );

    console.log('✅ Login success:', username);
    res.json({ token, role: user.role });
  });
});

// ================= MIDDLEWARE =================
const verifyToken = (req, res, next) => {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ error: "No token" });

  const token = auth.split(" ")[1];
  jwt.verify(token, SECRET, (err, decoded) => {
    if (err) return res.status(403).json({ error: "Invalid token" });
    req.user = decoded;
    next();
  });
};

const isAdmin = (req, res, next) => {
  if (req.user.role !== "admin")
    return res.status(403).json({ error: "Admin only" });
  next();
};

// ================= SWEETS =================
// GET (Public)
app.get("/api/sweets", (req, res) => {
  db.all("SELECT * FROM sweets", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows || []);
  });
});
// SEARCH SWEETS
app.get("/api/sweets/search", (req, res) => {
  const { name, category, minPrice, maxPrice } = req.query;

  let query = "SELECT * FROM sweets WHERE 1=1";
  let params = [];

  if (name) {
    query += " AND name LIKE ?";
    params.push(`%${name}%`);
  }
  if (category) {
    query += " AND category=?";
    params.push(category);
  }
  if (minPrice) {
    query += " AND price >= ?";
    params.push(minPrice);
  }
  if (maxPrice) {
    query += " AND price <= ?";
    params.push(maxPrice);
  }

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});


// ADD (ADMIN)
app.post("/api/sweets", verifyToken, isAdmin, (req, res) => {
  const { name, category, price, quantity } = req.body;
  db.run(
    "INSERT INTO sweets (name, category, price, quantity) VALUES (?,?,?,?)",
    [name, category, price, quantity],
    function(err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ message: "Sweet added", id: this.lastID });
    }
  );
});

// UPDATE (ADMIN)
app.put("/api/sweets/:id", verifyToken, isAdmin, (req, res) => {
  const { name, category, price, quantity } = req.body;
  db.run(
    "UPDATE sweets SET name=?, category=?, price=?, quantity=? WHERE id=?",
    [name, category, price, quantity, req.params.id],
    function(err) {
      if (this.changes === 0) return res.status(404).json({ error: "Not found" });
      res.json({ message: "Sweet updated" });
    }
  );
});

// DELETE (ADMIN)
app.delete("/api/sweets/:id", verifyToken, isAdmin, (req, res) => {
  db.run("DELETE FROM sweets WHERE id=?", [req.params.id], function(err) {
    if (this.changes === 0) return res.status(404).json({ error: "Not found" });
    res.json({ message: "Sweet deleted" });
  });
});

// PURCHASE
app.post("/api/sweets/:id/purchase", verifyToken, (req, res) => {
  db.run(
    "UPDATE sweets SET quantity = quantity - 1 WHERE id=? AND quantity > 0",
    [req.params.id],
    function(err) {
      if (this.changes === 0)
        return res.status(400).json({ error: "Out of stock" });
      res.json({ message: "Purchased" });
    }
  );
});
// RESTOCK (ADMIN ONLY)
app.post("/api/sweets/:id/restock", verifyToken, isAdmin, (req, res) => {
  const { quantity } = req.body;

  if (!quantity || quantity <= 0) {
    return res.status(400).json({ error: "Invalid quantity" });
  }

  db.run(
    "UPDATE sweets SET quantity = quantity + ? WHERE id=?",
    [quantity, req.params.id],
    function (err) {
      if (this.changes === 0)
        return res.status(404).json({ error: "Sweet not found" });

      res.json({ message: "Restocked successfully" });
    }
  );
});


// SERVER
app.listen(3000, () => {
  console.log("🚀 Backend running on http://localhost:3000");
  console.log("🎉 Login: admin / 123456");
});
