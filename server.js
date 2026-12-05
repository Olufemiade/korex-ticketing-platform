import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { db, createUser, passwordHash, verifyPassword } from "./src/db.js";
import { AppError, makeId, makeReference, validateText, validatePositiveInt, calculateRefund, signTicket, verifyTicket } from "./src/domain.js";

const PORT = Number(process.env.PORT || 3000);
const SECRET = process.env.TICKET_SECRET || "development-only-change-this-secret";
const PUBLIC_DIR = fileURLToPath(new URL("./public/", import.meta.url));
const mime = { ".html":"text/html", ".css":"text/css", ".js":"text/javascript", ".svg":"image/svg+xml" };
const sessions = new Map();
const rate = new Map();

function json(res, status, data) {
  res.writeHead(status, { "content-type":"application/json; charset=utf-8", "cache-control":"no-store" });
  res.end(JSON.stringify(data));
}
function secureHeaders(res) {
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("X-Frame-Options","DENY");
  res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("Content-Security-Policy","default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'");
}
async function body(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1_000_000) throw new AppError(413,"BODY_TOO_LARGE","Request body is too large.");
  }
  try { return raw ? JSON.parse(raw) : {}; }
  catch { throw new AppError(400,"BAD_JSON","Request body must be valid JSON."); }
}
function auth(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i,"");
  const session = db.prepare("SELECT s.user_id,u.name,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expires_at>?").get(token,Date.now());
  if (!session) throw new AppError(401,"UNAUTHORIZED","Please log in to continue.");
  return { ...session, token };
}
function requireRole(user, ...roles) {
  if (!roles.includes(user.role)) throw new AppError(403,"FORBIDDEN","You do not have permission to perform this action.");
}
function throttle(req) {
  const ip = req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const entry = rate.get(ip) || { start:now, count:0 };
  if (now-entry.start > 60_000) { entry.start=now; entry.count=0; }
  entry.count++;
  rate.set(ip,entry);
  if (entry.count > 180) throw new AppError(429,"RATE_LIMIT","Too many requests. Try again shortly.");
}
function eventView(id) {
  return db.prepare(`SELECT e.*,u.name organizer_name,
    (SELECT COALESCE(json_group_array(json_object('id',t.id,'name',t.name,'price_kobo',t.price_kobo,'capacity',t.capacity,'available',t.capacity-t.sold)), '[]') FROM ticket_tiers t WHERE t.event_id=e.id) tiers
    FROM events e JOIN users u ON u.id=e.organizer_id WHERE e.id=?`).get(id);
}
async function api(req,res,url) {
  const method=req.method, path=url.pathname, data = ["POST","PUT","PATCH"].includes(method) ? await body(req) : {};
  if (method==="GET" && path==="/api/health") return json(res,200,{status:"ok",service:"event-ticketing-api"});
  if (method==="POST" && path==="/api/auth/register") {
    const name=validateText(data.name,"Name",80), email=validateText(data.email,"Email",160).toLowerCase();
    const password=validateText(data.password,"Password",128);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length<8) throw new AppError(400,"INVALID_INPUT","Enter a valid email and a password of at least 8 characters.");
    if (db.prepare("SELECT id FROM users WHERE email=?").get(email)) throw new AppError(409,"EMAIL_EXISTS","An account with this email already exists.");
    const user=createUser({name,email,password,role:"attendee"});
    return json(res,201,{user});
  }
  if (method==="POST" && path==="/api/auth/login") {
    const email=String(data.email||"").toLowerCase(), row=db.prepare("SELECT * FROM users WHERE email=?").get(email);
    if (!row || !verifyPassword(String(data.password||""),row.password_hash)) throw new AppError(401,"LOGIN_FAILED","Email or password is incorrect.");
    const token=randomBytes(32).toString("hex");
    db.prepare("INSERT INTO sessions(token,user_id,expires_at) VALUES(?,?,?)").run(token,row.id,Date.now()+7*86400000);
    return json(res,200,{token,user:{id:row.id,name:row.name,email:row.email,role:row.role}});
  }
  if (method==="POST" && path==="/api/auth/logout") {
    const user=auth(req); db.prepare("DELETE FROM sessions WHERE token=?").run(user.token); return json(res,200,{message:"Logged out."});
  }
  if (method==="GET" && path==="/api/me") {
    const user=auth(req); return json(res,200,{user:{id:user.user_id,name:user.name,email:user.email,role:user.role}});
  }
  if (method==="GET" && path==="/api/events") {
    const q=(url.searchParams.get("q")||"").trim();
    const rows=db.prepare(`SELECT e.id,e.title,e.description,e.venue,e.starts_at,e.status,u.name organizer_name
      FROM events e JOIN users u ON u.id=e.organizer_id WHERE e.status='published'
      AND (e.title LIKE ? OR e.description LIKE ? OR e.venue LIKE ?) ORDER BY e.starts_at`).all(`%${q}%`,`%${q}%`,`%${q}%`);
    return json(res,200,{events:rows.map(e=>({...e,tiers:db.prepare("SELECT id,name,price_kobo,capacity,capacity-sold AS available FROM ticket_tiers WHERE event_id=?").all(e.id)}))});
  }
  if (method==="GET" && path.startsWith("/api/events/")) {
    const item=eventView(path.split("/")[3]); if (!item || item.status!=="published") throw new AppError(404,"NOT_FOUND","Event not found.");
    return json(res,200,{event:item});
  }
  if (method==="POST" && path==="/api/events") {
    const user=auth(req); requireRole(user,"organizer");
    const title=validateText(data.title,"Title"), description=validateText(data.description,"Description",3000), venue=validateText(data.venue,"Venue");
    const starts=new Date(data.starts_at); if (!Number.isFinite(starts.getTime()) || starts<=new Date()) throw new AppError(400,"INVALID_DATE","Event date must be in the future.");
    if (!Array.isArray(data.tiers)||!data.tiers.length) throw new AppError(400,"INVALID_TIERS","Add at least one ticket tier.");
    const eventId=makeId("evt_");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT INTO events(id,organizer_id,title,description,venue,starts_at,status) VALUES(?,?,?,?,?,?,?)").run(eventId,user.user_id,title,description,venue,starts.toISOString(),data.publish?"published":"draft");
      const add=db.prepare("INSERT INTO ticket_tiers(id,event_id,name,price_kobo,capacity) VALUES(?,?,?,?,?)");
      for (const t of data.tiers) add.run(makeId("tier_"),eventId,validateText(t.name,"Tier name",60),validatePositiveInt(t.price_kobo,"Price",100000000),validatePositiveInt(t.capacity,"Capacity",100000));
      db.exec("COMMIT");
    } catch(e) { db.exec("ROLLBACK"); throw e; }
    return json(res,201,{event:eventView(eventId)});
  }
  if (method==="PATCH" && path.match(/^\/api\/events\/[^/]+\/publish$/)) {
    const user=auth(req); requireRole(user,"organizer");
    const id=path.split("/")[3], event=db.prepare("SELECT * FROM events WHERE id=?").get(id);
    if (!event || event.organizer_id!==user.user_id) throw new AppError(404,"NOT_FOUND","Event not found.");
    db.prepare("UPDATE events SET status=? WHERE id=?").run(data.publish===false?"draft":"published",id);
    return json(res,200,{event:eventView(id)});
  }
  if (method==="POST" && path==="/api/bookings") {
    const user=auth(req); requireRole(user,"attendee");
    const tierId=validateText(data.tier_id,"Ticket tier"), quantity=validatePositiveInt(data.quantity,"Quantity",10);
    const tier=db.prepare("SELECT t.*,e.status event_status,e.starts_at FROM ticket_tiers t JOIN events e ON e.id=t.event_id WHERE t.id=?").get(tierId);
    if (!tier || tier.event_status!=="published") throw new AppError(404,"NOT_FOUND","Published ticket tier not found.");
    db.exec("BEGIN IMMEDIATE");
    try {
      const current=db.prepare("SELECT capacity,sold FROM ticket_tiers WHERE id=?").get(tierId);
      if (current.capacity-current.sold<quantity) throw new AppError(409,"SOLD_OUT","Not enough tickets remain. Join the waitlist instead.");
      const bookingId=makeId("bk_"), reference=makeReference(), amount=tier.price_kobo*quantity, ticketToken=signTicket(bookingId,SECRET);
      db.prepare("UPDATE ticket_tiers SET sold=sold+? WHERE id=?").run(quantity,tierId);
      db.prepare(`INSERT INTO bookings(id,reference,attendee_id,event_id,tier_id,quantity,amount_kobo,status,payment_status,ticket_token)
        VALUES(?,?,?,?,?,?,?,'confirmed','paid',?)`).run(bookingId,reference,user.user_id,tier.event_id,tierId,quantity,amount,ticketToken);
      db.exec("COMMIT");
      return json(res,201,{booking:{id:bookingId,reference,quantity,amount_kobo:amount,status:"confirmed",payment_status:"paid",ticket_token:ticketToken},message:"Mock payment successful. No real money was charged."});
    } catch(e) { db.exec("ROLLBACK"); throw e; }
  }
  if (method==="GET" && path==="/api/bookings/mine") {
    const user=auth(req); requireRole(user,"attendee");
    return json(res,200,{bookings:db.prepare(`SELECT b.id,b.reference,b.quantity,b.amount_kobo,b.status,b.payment_status,b.ticket_token,e.title event_title,e.venue,e.starts_at,t.name tier_name
      FROM bookings b JOIN events e ON e.id=b.event_id JOIN ticket_tiers t ON t.id=b.tier_id WHERE b.attendee_id=? ORDER BY b.created_at DESC`).all(user.user_id)});
  }
  if (method==="POST" && path.match(/^\/api\/bookings\/[^/]+\/cancel$/)) {
    const user=auth(req); requireRole(user,"attendee");
    const id=path.split("/")[3]; db.exec("BEGIN IMMEDIATE");
    try {
      const b=db.prepare("SELECT b.*,e.starts_at FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.id=? AND b.attendee_id=?").get(id,user.user_id);
      if (!b || b.status!=="confirmed") throw new AppError(404,"NOT_CANCELLABLE","Booking cannot be cancelled.");
      const refund=calculateRefund(b.amount_kobo,b.starts_at);
      db.prepare("UPDATE bookings SET status=?,payment_status=? WHERE id=?").run(refund>0?"refunded":"cancelled",refund>0?"refunded":"paid",id);
      db.prepare("UPDATE ticket_tiers SET sold=MAX(0,sold-?) WHERE id=?").run(b.quantity,b.tier_id);
      const next=db.prepare("SELECT * FROM waitlist WHERE tier_id=? AND status='waiting' ORDER BY created_at LIMIT 1").get(b.tier_id);
      if (next) db.prepare("UPDATE waitlist SET status='offered',offered_until=? WHERE id=?").run(new Date(Date.now()+15*60000).toISOString(),next.id);
      db.exec("COMMIT");
      return json(res,200,{message:"Booking cancelled.",refund_kobo:refund,waitlist_offer_created:Boolean(next)});
    } catch(e) { db.exec("ROLLBACK"); throw e; }
  }
  if (method==="POST" && path==="/api/waitlist") {
    const user=auth(req); requireRole(user,"attendee");
    const tierId=validateText(data.tier_id,"Ticket tier"), quantity=validatePositiveInt(data.quantity,"Quantity",10);
    const tier=db.prepare("SELECT t.*,e.status event_status FROM ticket_tiers t JOIN events e ON e.id=t.event_id WHERE t.id=?").get(tierId);
    if (!tier || tier.event_status!=="published") throw new AppError(404,"NOT_FOUND","Ticket tier not found.");
    const id=makeId("wl_");
    db.prepare("INSERT INTO waitlist(id,attendee_id,event_id,tier_id,quantity) VALUES(?,?,?,?,?)").run(id,user.user_id,tier.event_id,tierId,quantity);
    return json(res,201,{waitlist:{id,status:"waiting"},message:"You have joined the waitlist."});
  }
  if (method==="POST" && path==="/api/waitlist/accept") {
    const user=auth(req); requireRole(user,"attendee");
    const item=db.prepare("SELECT * FROM waitlist WHERE id=? AND attendee_id=? AND status='offered'").get(data.waitlist_id,user.user_id);
    if (!item || new Date(item.offered_until)<new Date()) throw new AppError(410,"OFFER_EXPIRED","This waitlist offer has expired.");
    const tier=db.prepare("SELECT * FROM ticket_tiers WHERE id=?").get(item.tier_id);
    if (tier.capacity-tier.sold<item.quantity) throw new AppError(409,"SOLD_OUT","The tickets are no longer available.");
    db.exec("BEGIN IMMEDIATE");
    try {
      const id=makeId("bk_"), reference=makeReference(), token=signTicket(id,SECRET);
      db.prepare("UPDATE ticket_tiers SET sold=sold+? WHERE id=?").run(item.quantity,item.tier_id);
      db.prepare(`INSERT INTO bookings(id,reference,attendee_id,event_id,tier_id,quantity,amount_kobo,status,payment_status,ticket_token)
        VALUES(?,?,?,?,?,?,?,'confirmed','paid',?)`).run(id,reference,user.user_id,item.event_id,item.tier_id,item.quantity,tier.price_kobo*item.quantity,token);
      db.prepare("UPDATE waitlist SET status='accepted' WHERE id=?").run(item.id);
      db.exec("COMMIT");
      return json(res,201,{booking:{id,reference,ticket_token:token},message:"Offer accepted. Mock payment successful."});
    } catch(e) { db.exec("ROLLBACK"); throw e; }
  }
  if (method==="POST" && path==="/api/staff/checkin") {
    const user=auth(req); requireRole(user,"staff");
    const bookingId=verifyTicket(data.ticket_token,SECRET);
    if (!bookingId) throw new AppError(400,"INVALID_TICKET","Ticket signature is invalid.");
    const booking=db.prepare("SELECT * FROM bookings WHERE id=?").get(bookingId);
    if (!booking || booking.status!=="confirmed") throw new AppError(404,"INVALID_TICKET","Ticket is not valid for entry.");
    try {
      db.prepare("INSERT INTO checkins(id,booking_id,staff_id) VALUES(?,?,?)").run(makeId("ci_"),bookingId,user.user_id);
    } catch { throw new AppError(409,"ALREADY_USED","This ticket has already been checked in."); }
    return json(res,200,{message:"Ticket validated. Entry approved.",reference:booking.reference});
  }
  if (method==="GET" && path==="/api/organizer/summary") {
    const user=auth(req); requireRole(user,"organizer");
    const events=db.prepare("SELECT * FROM events WHERE organizer_id=? ORDER BY created_at DESC").all(user.user_id);
    const stats=db.prepare(`SELECT COUNT(*) bookings,COALESCE(SUM(amount_kobo),0) revenue_kobo FROM bookings b JOIN events e ON e.id=b.event_id WHERE e.organizer_id=? AND b.status='confirmed'`).get(user.user_id);
    return json(res,200,{events:events.map(e=>({...e,tiers:db.prepare("SELECT * FROM ticket_tiers WHERE event_id=?").all(e.id)})),stats});
  }
  throw new AppError(404,"NOT_FOUND","API endpoint not found.");
}

async function handler(req,res) {
  secureHeaders(res);
  try {
    throttle(req);
    const url=new URL(req.url,"http://localhost");
    if (url.pathname.startsWith("/api/")) return await api(req,res,url);
    if (req.method!=="GET" && req.method!=="HEAD") throw new AppError(405,"METHOD_NOT_ALLOWED","Method not allowed.");
    const path=url.pathname==="/"?"/index.html":decodeURIComponent(url.pathname);
    const file=resolve(PUBLIC_DIR,`.${path}`);
    const relativePath=relative(PUBLIC_DIR,file);
    if (relativePath===".." || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
      throw new AppError(404,"NOT_FOUND","File not found.");
    }
    let content;
    try {
      content=await readFile(file);
    } catch (e) {
      if (e.code==="ENOENT" || e.code==="EISDIR") throw new AppError(404,"NOT_FOUND","File not found.");
      throw e;
    }
    res.writeHead(200,{"content-type":mime[extname(file)]||"application/octet-stream"});
    res.end(content);
  } catch(e) {
    if (e instanceof AppError) return json(res,e.status,{error:{code:e.code,message:e.message}});
    console.error(e);
    return json(res,500,{error:{code:"INTERNAL_ERROR",message:"An unexpected server error occurred."}});
  }
}
export default handler;

if (!process.env.VERCEL) {
  http.createServer(handler).listen(PORT,()=>console.log(`Event platform running at http://localhost:${PORT}`));
}

// Optional local demo accounts; set passwords through environment variables.
if (process.env.DEMO_PASSWORD) {
  for (const [email,role,name] of [
    [process.env.DEMO_ORGANIZER_EMAIL||"organizer@example.com","organizer","Demo Organizer"],
    [process.env.DEMO_STAFF_EMAIL||"staff@example.com","staff","Demo Staff"],
    [process.env.DEMO_ATTENDEE_EMAIL||"attendee@example.com","attendee","Demo Attendee"]
  ]) {
    if (!db.prepare("SELECT id FROM users WHERE email=?").get(email)) createUser({name,email,password:process.env.DEMO_PASSWORD,role});
  }
}
