const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const app = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false });
const PORT = process.env.PORT || 3000;

if (!process.env.DATABASE_URL || !process.env.SESSION_SECRET || !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
  console.error("Missing required environment variables. See .env.example.");
  process.exit(1);
}
if (process.env.SESSION_SECRET.length < 32) {
  console.error("SESSION_SECRET must be at least 32 characters.");
  process.exit(1);
}

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], imgSrc: ["'self'", "data:"], styleSrc: ["'self'", "'unsafe-inline'"],
  scriptSrc: ["'self'"], connectSrc: ["'self'"], objectSrc: ["'none'"], upgradeInsecureRequests: []
}}}));
app.use(express.json({ limit: "20kb" }));
app.use(express.urlencoded({ extended: false, limit: "20kb" }));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
app.use("/api/register", authLimiter);
app.use("/api/login", authLimiter);
app.use(session({
  store: new PgSession({ pool, tableName: "user_sessions", createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user',
      free_generations_used INTEGER NOT NULL DEFAULT 0,
      premium_until TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS payment_requests (
      id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      transaction_ref TEXT UNIQUE NOT NULL, amount_npr INTEGER NOT NULL DEFAULT 499,
      status TEXT NOT NULL DEFAULT 'pending', admin_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), reviewed_at TIMESTAMPTZ
    );
  `);
  const email = process.env.ADMIN_EMAIL.toLowerCase().trim();
  const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
  await pool.query(
    `INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,'admin')
     ON CONFLICT(email) DO UPDATE SET role='admin'`,
    ["AimFly Pro Owner", email, hash]
  );
}
function requireAuth(req,res,next){ if(!req.session.user) return res.status(401).json({error:"Please log in."}); next(); }
function requireAdmin(req,res,next){ if(!req.session.user || req.session.user.role!=="admin") return res.status(403).json({error:"Admin access required."}); next(); }
function sameOrigin(req,res,next) {
  if (!["GET","HEAD","OPTIONS"].includes(req.method)) {
    const origin=req.get("origin");
    const base=process.env.APP_BASE_URL;
    if (origin && base && new URL(origin).origin !== new URL(base).origin) return res.status(403).json({error:"Request origin not allowed."});
  }
  next();
}
app.use("/api", sameOrigin);

app.post("/api/register", async (req,res)=>{
  try {
    const name=String(req.body.name||"").trim().slice(0,80);
    const email=String(req.body.email||"").trim().toLowerCase();
    const password=String(req.body.password||"");
    if(!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length<10 || password.length>100)
      return res.status(400).json({error:"Enter a name, valid email and password of at least 10 characters."});
    const hash=await bcrypt.hash(password,12);
    const result=await pool.query("INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id,name,email,role,free_generations_used,premium_until", [name,email,hash]);
    req.session.user=result.rows[0]; res.status(201).json({user:req.session.user});
  } catch(e){ if(e.code==="23505") return res.status(409).json({error:"An account with this email already exists."}); console.error(e); res.status(500).json({error:"Could not create account."}); }
});
app.post("/api/login", async(req,res)=>{
  const email=String(req.body.email||"").trim().toLowerCase(), password=String(req.body.password||"");
  const r=await pool.query("SELECT * FROM users WHERE email=$1",[email]);
  if(!r.rowCount || !(await bcrypt.compare(password,r.rows[0].password_hash))) return res.status(401).json({error:"Invalid email or password."});
  const u=r.rows[0]; req.session.regenerate(err=>{ if(err) return res.status(500).json({error:"Login failed."}); req.session.user={id:u.id,name:u.name,email:u.email,role:u.role}; res.json({user:req.session.user}); });
});
app.post("/api/logout",requireAuth,(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get("/api/me",requireAuth,async(req,res)=>{
  const r=await pool.query("SELECT id,name,email,role,free_generations_used,premium_until FROM users WHERE id=$1",[req.session.user.id]);
  if(!r.rowCount) return res.status(401).json({error:"Account not found."});
  res.json({user:r.rows[0],premiumActive:!!r.rows[0].premium_until && new Date(r.rows[0].premium_until)>new Date()});
});
app.post("/api/generate",requireAuth,async(req,res)=>{
  const prompt=String(req.body.prompt||"").trim().slice(0,500);
  if(!prompt) return res.status(400).json({error:"Enter what you want to promote."});
  const r=await pool.query("SELECT free_generations_used,premium_until FROM users WHERE id=$1",[req.session.user.id]);
  const u=r.rows[0], premium=u.premium_until && new Date(u.premium_until)>new Date();
  if(!premium && u.free_generations_used>=2) return res.status(402).json({error:"Your 2 free basic generations are used. Upgrade to Premium for NPR 499/month."});
  if(!premium) await pool.query("UPDATE users SET free_generations_used=free_generations_used+1 WHERE id=$1",[req.session.user.id]);
  const output=`✨ ${prompt}\\n\\nDiscover something special with your business. Connect with us today and let us help you make every customer interaction count.\\n\\n#AimFlyPro #SmallBusiness #BusinessGrowth`;
  res.json({output,quality:"basic-template",notice:"Prototype generator: this uses a built-in template, not a live AI model."});
});
app.post("/api/payment-requests",requireAuth,async(req,res)=>{
  const ref=String(req.body.transactionRef||"").trim().slice(0,100);
  if(!/^[A-Za-z0-9-]{5,100}$/.test(ref)) return res.status(400).json({error:"Enter a valid transaction reference."});
  try {
    const r=await pool.query("INSERT INTO payment_requests(user_id,transaction_ref) VALUES($1,$2) RETURNING id,status,created_at",[req.session.user.id,ref]);
    res.status(201).json({request:r.rows[0],message:"Request submitted. Premium activates only after owner verifies payment."});
  } catch(e){ if(e.code==="23505") return res.status(409).json({error:"This transaction reference was already submitted."}); console.error(e); res.status(500).json({error:"Could not submit payment request."}); }
});
app.get("/api/admin/payment-requests",requireAdmin,async(req,res)=>{
  const r=await pool.query(`SELECT p.id,p.transaction_ref,p.amount_npr,p.status,p.created_at,u.name,u.email
    FROM payment_requests p JOIN users u ON u.id=p.user_id ORDER BY p.created_at DESC LIMIT 200`);
  res.json({requests:r.rows});
});
app.post("/api/admin/payment-requests/:id/review",requireAdmin,async(req,res)=>{
  const id=Number(req.params.id), decision=req.body.decision;
  if(!Number.isSafeInteger(id)||!["approve","reject"].includes(decision)) return res.status(400).json({error:"Invalid review request."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const p=await client.query("SELECT * FROM payment_requests WHERE id=$1 FOR UPDATE",[id]);
    if(!p.rowCount || p.rows[0].status!=="pending"){await client.query("ROLLBACK");return res.status(409).json({error:"Request not found or already reviewed."});}
    if(decision==="approve") await client.query("UPDATE users SET premium_until=GREATEST(COALESCE(premium_until,NOW()),NOW()) + INTERVAL '30 days' WHERE id=$1",[p.rows[0].user_id]);
    await client.query("UPDATE payment_requests SET status=$1,reviewed_at=NOW() WHERE id=$2",[decision==="approve"?"approved":"rejected",id]);
    await client.query("COMMIT"); res.json({ok:true,status:decision==="approve"?"approved":"rejected"});
  } catch(e){await client.query("ROLLBACK");console.error(e);res.status(500).json({error:"Could not review request."});}
  finally{client.release();}
});
app.use(express.static(path.join(__dirname,"public")));
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(PORT,()=>console.log(`AimFly Pro listening on ${PORT}`));
