import { db, createUser } from "../src/db.js";
import { makeId } from "../src/domain.js";
const password=process.env.DEMO_PASSWORD||"DemoPass123!";
const accounts=[
 ["organizer@example.com","organizer","Demo Organizer"],
 ["attendee@example.com","attendee","Demo Attendee"],
 ["staff@example.com","staff","Demo Staff"]
];
for(const [email,role,name] of accounts){
 if(!db.prepare("SELECT id FROM users WHERE email=?").get(email)) createUser({name,email,password,role});
}
const organizer=db.prepare("SELECT id FROM users WHERE email='organizer@example.com'").get();
if(!db.prepare("SELECT id FROM events WHERE title='Lagos Creative Meetup'").get()){
 const id=makeId("evt_");
 db.prepare("INSERT INTO events(id,organizer_id,title,description,venue,starts_at,status) VALUES(?,?,?,?,?,?,?)")
 .run(id,organizer.id,"Lagos Creative Meetup","A gathering for creative minds, founders and makers.","Landmark Centre, Lagos",new Date(Date.now()+30*86400000).toISOString(),"published");
 db.prepare("INSERT INTO ticket_tiers(id,event_id,name,price_kobo,capacity) VALUES(?,?,?,?,?)")
 .run(makeId("tier_"),id,"General Admission",500000,100);
}
console.log("Demo data ready. Accounts: organizer@example.com, attendee@example.com, staff@example.com");
console.log("Password:",password);
