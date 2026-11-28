// Fiktio Oy's office Christmas party (pikkujoulut), Friday 27.11.2026.
// Every person, place and event is made up. The data is a Cypher script that
// the in-browser Relate (WASM, :memory:) runs one statement at a time.
// Nothing is fetched from the network.
//
// Text values are { fi, en }: build(lang) picks one language before loading,
// so the graph itself holds the language you view the page in. Keys used in
// queries (key, kind, item, topic) are language-neutral.

const T = (fi, en) => ({ fi, en });

const PEOPLE = [
  ["Tuula", T("toimitusjohtaja", "CEO"), "👩‍💼"], ["Make", T("myyntijohtaja", "sales director"), "🕺"],
  ["Riikka", T("talouspäällikkö", "head of finance"), "📊"], ["Jere", T("harjoittelija", "intern"), "🧑‍🎓"],
  ["Sanna", T("HR", "HR"), "🙋‍♀️"], ["Pekka", T("IT-tuki", "IT support"), "🛠️"],
  ["Lotta", T("markkinointi", "marketing"), "📣"], ["Onni", T("koodari", "developer"), "👨‍💻"],
];

const PLACES = [
  ["restaurant", T("Ravintola Poro & Pippuri", "Reindeer & Pepper restaurant"), "party", "🍽️"],
  ["cloakroom", T("Poro & Pippurin narikka", "Restaurant cloakroom"), "party", "🧥"],
  ["karaoke", T("Karaokebaari Laulava Lohi", "Singing Salmon karaoke bar"), "afterparty", "🎤"],
  ["micstand", T("Lohen mikkiteline", "Karaoke mic stand"), "afterparty", "🎙️"],
  ["lostfound", T("Lohen löytötavaralaatikko", "Karaoke lost & found box"), "afterparty", "📦"],
  ["kiosk", T("Nakkikioski Yön Kuningas", "Night King hot-dog kiosk"), "afterparty", "🌭"],
  ["office", T("Fiktio Oy:n toimisto", "Fiktio Ltd office"), "afterparty", "🏢"],
  ["sauna", T("Toimiston sauna", "Office sauna"), "afterparty", "🧖"],
];

const ITEMS = [
  ["scarf", T("TJ:n punainen villahuivi", "The CEO's red wool scarf"), "Tuula", "🧣"],
  ["coat", T("Maken musta toppatakki", "Make's black puffer coat"), "Make", "🧥"],
  ["phone", T("Maken työpuhelin", "Make's work phone"), "Make", "📱"],
];

// kind -> display name
export const KINDS = {
  coat_tag: T("narikkalappu", "cloakroom ticket"), sighting: T("havainto", "sighting"), photo: T("kuva", "photo"),
  receipt: T("kuitti", "receipt"), video: T("video", "video"), taxi: T("taksikuitti", "taxi receipt"),
  post: T("julkaisu", "post"), access_log: T("kulunvalvonta", "door access log"), fire_report: T("palokunta", "fire brigade report"),
};

const EVIDENCE = [
  ["E1", "coat_tag", "2026-11-27T18:05", "cloakroom", ["Tuula"], T("Narikkalappu #47: takki ja punainen huivi.", "Cloakroom ticket #47: coat and red scarf.")],
  ["E2", "sighting", "2026-11-27T21:40", "cloakroom", ["Make"], T("Narikkatyöntekijä: pitkä mies sanoi 'TJ käski hakea' ja vei lapulla #47 punaisen huivin.", "Cloakroom attendant: a tall man said 'the CEO asked me to fetch it' and took the red scarf on ticket #47.")],
  ["E11", "photo", "2026-11-27T22:30", "restaurant", ["Tuula", "Sanna", "Onni"], T("Jälkiruoka. Tuulalla ei ole enää huivia.", "Dessert. Tuula no longer has her scarf.")],
  ["E10", "taxi", "2026-11-27T23:05", "restaurant", ["Sanna"], T("Taksi Poro & Pippurilta kotiin klo 23.05.", "Taxi home from the restaurant at 23:05.")],
  ["E3", "photo", "2026-11-27T23:10", "karaoke", ["Make", "Jere", "Lotta"], T("Make pukee punaisen huivin Jeren kaulaan: 'harjoittelijan kunniamerkki'.", "Make wraps the red scarf around Jere's neck: 'the intern's medal of honour'.")],
  ["E4", "receipt", "2026-11-28T00:20", "karaoke", ["Make"], T("14 x jättiglögi ja piparit koko porukalle, maksettu Maken yrityskortilla.", "14 x jumbo glögi (mulled berry juice) and gingerbread for everyone, paid with Make's company card.")],
  ["E5", "video", "2026-11-28T00:45", "micstand", ["Jere", "Riikka"], T("Jere sitoo huivin mikkitelineeseen power-balladin kertosäkeessä. Riikka laulaa taustoja.", "Jere ties the scarf to the mic stand during a power-ballad chorus. Riikka sings backing vocals.")],
  ["E6", "photo", "2026-11-28T01:30", "karaoke", ["Riikka", "Pekka"], T("Riikka ja Pekka kilistävät glögimukeja, kello näkyy taustalla.", "Riikka and Pekka clink glögi mugs, the clock visible behind them.")],
  ["E12", "access_log", "2026-11-28T01:38", "office", ["Riikka", "Pekka"], T("Kulunvalvonta: Riikan ja Pekan kulkukortit, ulko-ovi 01.38. 'Jatkojen jatkot' toimiston saunassa.", "Door access log: Riikka's and Pekka's badges, front door 01:38. 'After-after-party' in the office sauna.")],
  ["E13", "fire_report", "2026-11-28T01:52", "sauna", ["Riikka", "Pekka"], T("Palokunnan käyntiraportti: automaattinen paloilmoitus, syy grillimakkara kiukaalla. Paikalla kaksi saunatossuista työntekijää, jotka tarjosivat miehistölle makkaraa.", "Fire brigade report: automatic fire alarm, cause a grilled sausage on the sauna stove. Two employees in sauna slippers on site, offering the crew sausages.")],
  ["E7", "taxi", "2026-11-28T02:14", "office", ["Riikka"], T("Taksi toimistolta kotiin, kuitti Riikan kuluraportissa selitteellä 'asiakastapaaminen'.", "Taxi home from the office, filed in Riikka's expense report as 'client meeting'.")],
  ["E8", "receipt", "2026-11-28T02:35", "kiosk", ["Onni", "Make"], T("2 x Kuninkaan erikoinen. Make lainaa takkinsa Onnille: 'pidä sä, mulla on lämmin'.", "2 x King's Special. Make lends his coat to Onni: 'you keep it, I'm warm'.")],
  ["E14", "taxi", "2026-11-28T02:50", "kiosk", ["Make"], T("Taksi nakkikioskilta kotiin. Kuljettajan merkintä: asiakkaalla ei takkia, ulkona −6 °C.", "Taxi home from the hot-dog kiosk. Driver's note: customer had no coat, −6 °C outside.")],
  ["E15", "access_log", "2026-11-28T04:47", "office", ["Jere"], T("Jeren kulkukortti 04.47. Siivooja löysi hänet lauantaiaamuna nukkumasta neuvotteluhuone Innovaation sohvalta.", "Jere's badge at 04:47. The cleaner found him on Saturday morning asleep on the sofa of meeting room 'Innovation'.")],
  ["E9", "post", "2026-11-29T11:02", "lostfound", [], T("Laulava Lohi Instagramissa: 'Mikkitelineestä löytyi punainen villahuivi. Omistaja saa hakea!'", "Singing Salmon on Instagram: 'Found a red wool scarf tied to our mic stand. Owner, come and get it!'")],
];

const HANDED = [
  ["Tuula", "cloakroom", "scarf", "E1"], ["cloakroom", "Make", "scarf", "E2"], ["Make", "Jere", "scarf", "E3"],
  ["Jere", "micstand", "scarf", "E5"], ["micstand", "lostfound", "scarf", "E9"], ["Make", "Onni", "coat", "E8"],
];

const CH = { email: T("sähköposti", "email"), wa: T("WhatsApp", "WhatsApp"), slack: T("Slack #yleinen", "Slack #general"), all: T("Slack #koko-firma", "Slack #all-company") };
const MESSAGES = [
  ["M1", "Tuula", "email", "2026-11-13T09:12", T("Pikkujoulubudjetissa on rivi 'vapaamuotoista ohjelmaa'. Toivon, että tänä vuonna joku vihdoin laulaa.", "The party budget has a line for 'free-form programme'. I hope this year someone finally sings.")],
  ["M2", "Pekka", "slack", "2026-11-20T14:03", T("Varasin varmuuden vuoksi Laulavasta Lohesta karaokehuoneen klo 23–03 😇", "Booked a karaoke room at the Singing Salmon for 23–03, just in case 😇")],
  ["M3", "Jere", "wa", "2026-11-27T22:31", T("kuka lähtee karaokeen??", "who's up for karaoke??")],
  ["M4", "Lotta", "wa", "2026-11-27T22:40", T("JATKOT LOHESSA 🐟🎤", "AFTER-PARTY AT THE SALMON 🐟🎤")],
  ["M5", "Make", "wa", "2026-11-27T22:41", T("Mä tarjoan ekat glögit", "First round of glögi is on me")],
  ["Y1", "Make", "all", "2026-11-28T03:12", T("MÄ RAKASTAN TEITÄ KAIKKIA ❤️❤️ ens vuonna palkankorotus kaikille!!! t. Make", "I LOVE YOU ALL ❤️❤️ pay rise for everyone next year!!! – Make")],
  ["S1", "Tuula", "wa", "2026-11-29T09:14", T("Onko kukaan nähnyt mun punaista huivia? 🧣", "Has anyone seen my red scarf? 🧣")],
  ["S2", "Make", "wa", "2026-11-29T09:20", T("En ollut edes jatkoilla, lähdin heti ruoan jälkeen.", "I wasn't even at the after-party, I left right after dinner.")],
  ["S3", "Riikka", "wa", "2026-11-29T09:22", T("Sama, mä olin kotona jo yhdeltätoista.", "Same, I was home by eleven.")],
  ["S4", "Sanna", "wa", "2026-11-29T09:25", T("Mä lähdin kotiin yhdeltätoista 🙋‍♀️", "I went home at eleven 🙋‍♀️")],
  ["S5", "Onni", "wa", "2026-11-29T09:31", T("Kenen takki tää on? Taskussa on 14 glögin kuitti.", "Whose coat is this? There's a receipt for 14 glögis in the pocket.")],
  ["S6", "Lotta", "wa", "2026-11-29T09:40", T("Kenen idea ne jatkot edes oli 😅 Jeren?", "Whose idea was the after-party anyway 😅 Jere's?")],
  ["S7", "Jere", "wa", "2026-11-29T09:42", T("Ei mun! Pekka oli varannut jo huoneen.", "Not mine! Pekka had already booked the room.")],
  ["S10", "Pekka", "wa", "2026-11-29T09:44", T("Miksi mun kulkukortti on jäädytetty? 🤔", "Why has my door badge been frozen? 🤔")],
  ["S11", "Sanna", "wa", "2026-11-29T09:46", T("Kiinteistöhuolto soitti: palohälytys TOIMISTON SAUNASSA yöllä. Puhutaan maanantaina, Pekka.", "Facilities called: fire alarm IN THE OFFICE SAUNA last night. Let's talk on Monday, Pekka.")],
  ["S8", "Make", "wa", "2026-11-29T09:48", T("KUKA HITTO kirjoitti mun nimissä koko firmalle??? En ole lähettänyt mitään!", "WHO on earth posted to the whole company in my name??? I didn't send anything!")],
  ["S9", "Tuula", "wa", "2026-11-29T09:50", T("Palkankorotuksista puhutaan maanantaina 🙂", "We'll talk about pay rises on Monday 🙂")],
];
const THREADS = [["M2", "M1", "INSPIRED_BY"], ["M3", "M2", "INSPIRED_BY"], ["M4", "M3", "REPLY_TO"], ["M5", "M4", "REPLY_TO"], ["S6", "M4", "REPLY_TO"], ["S7", "S6", "REPLY_TO"]];
const CLAIMS = [["Make", "S2", "2026-11-27T21:30"], ["Riikka", "S3", "2026-11-27T23:00"], ["Sanna", "S4", "2026-11-27T23:00"]];
const SUNDAY_IDS = ["S1", "S2", "S3", "S5", "S6", "S7", "S10", "S11", "S8", "S9"];

export function build(lang) {
  const tr = (v) => (v && typeof v === "object" && "fi" in v ? v[lang] : v);
  const L = (fi, en) => (lang === "en" ? en : fi);
  const STEPS = [
    { label: L("Henkilöt", "People"), cypher: `UNWIND $rows AS r
CREATE (:Person {key: r.name, name: r.name, role: r.role, icon: r.icon})`,
      params: { rows: PEOPLE.map(([name, role, icon]) => ({ name, role: tr(role), icon })) } },
    { label: L("Paikat", "Places"), cypher: `UNWIND $rows AS r
CREATE (:Place {key: r.key, name: r.name, kind: r.kind, icon: r.icon})`,
      params: { rows: PLACES.map(([key, name, kind, icon]) => ({ key, name: tr(name), kind, icon })) } },
    { label: L("Esineet", "Items"), cypher: `UNWIND $rows AS r
CREATE (:Item {key: r.key, name: r.name, owner: r.owner, icon: r.icon})`,
      params: { rows: ITEMS.map(([key, name, owner, icon]) => ({ key, name: tr(name), owner, icon })) } },
    { label: L("Todisteet: kuitit, kuvat, lokit", "Evidence: receipts, photos, logs"), cypher: `UNWIND $rows AS r
MATCH (pl:Place {key: r.at})
CREATE (e:Evidence {id: r.id, kind: r.kind, label: r.label, t: datetime(r.t), text: r.text})-[:AT]->(pl)
WITH e, r
UNWIND r.shows AS who
MATCH (p:Person {key: who})
CREATE (e)-[:SHOWS]->(p)`,
      params: { rows: EVIDENCE.map(([id, kind, t, at, shows, text]) => ({ id, kind, label: tr(KINDS[kind]), t, at, shows, text: tr(text) })) } },
    { label: L("Kuka antoi mitä kenelle", "Who handed what to whom"), cypher: `UNWIND $rows AS r
MATCH (a {key: r.from}), (b {key: r.to}), (e:Evidence {id: r.ev})
CREATE (a)-[:HANDED {item: r.item, t: e.t, ev: r.ev}]->(b)`,
      params: { rows: HANDED.map(([from, to, item, ev]) => ({ from, to, item, ev })) } },
    { label: L("Kenen esine, missä todisteissa", "Who owns what, which evidence mentions it"), cypher: `MATCH (i:Item), (o:Person {key: i.owner})
CREATE (i)-[:OWNED_BY]->(o)
WITH i
MATCH (e:Evidence) WHERE (i.key = 'scarf' AND e.id IN ['E1', 'E2', 'E3', 'E5', 'E9'])
   OR (i.key = 'coat' AND e.id IN ['E8', 'E14'])
   OR (i.key = 'phone' AND e.id IN ['E4'])
CREATE (e)-[:MENTIONS]->(i)`, params: null },
    { label: L("Puhelin oli takin taskussa", "The phone was in the coat pocket"), cypher: `MATCH (phone:Item {key: 'phone'}), (coat:Item {key: 'coat'})
CREATE (phone)-[:IN {note: $note}]->(coat)`, params: { note: L("sisätasku", "inside pocket") } },
    { label: L("Viestit", "Messages"), cypher: `UNWIND $rows AS r
MATCH (p:Person {key: r.by})
CREATE (m:Message {id: r.id, channel: r.ch, t: datetime(r.t), text: r.text})-[:SENT_BY]->(p)`,
      params: { rows: MESSAGES.map(([id, by, ch, t, text]) => ({ id, by, ch: tr(CH[ch]), t, text: tr(text) })) } },
    { label: L("Viestiketjut: vastaukset ja ideoiden alkuperä", "Threads: replies and where ideas came from"), cypher: `UNWIND $rows AS r
MATCH (a:Message {id: r.a}), (b:Message {id: r.b})
CALL (a, b, r) { WITH a, b, r WHERE r.type = 'REPLY_TO' CREATE (a)-[:REPLY_TO]->(b) }
CALL (a, b, r) { WITH a, b, r WHERE r.type = 'INSPIRED_BY' CREATE (a)-[:INSPIRED_BY]->(b) }`,
      params: { rows: THREADS.map(([a, b, type]) => ({ a, b, type })) } },
    { label: L("Mistä laitteesta yöviesti lähti", "Which device sent the 3 a.m. message"), cypher: `MATCH (m:Message {id: 'Y1'}), (phone:Item {key: 'phone'})
CREATE (m)-[:SENT_FROM {app: 'Slack'}]->(phone)`, params: null },
    { label: L("Väitteet kotiinlähdöstä", "Claims about going home"), cypher: `UNWIND $rows AS r
MATCH (p:Person {key: r.by}), (m:Message {id: r.msg})
CREATE (p)-[:CLAIMS]->(c:Claim {topic: 'went_home', left_at: datetime(r.left), text: m.text})-[:IN]->(m)`,
      params: { rows: CLAIMS.map(([by, msg, left]) => ({ by, msg, left })) } },
  ];

  const byId = Object.fromEntries(MESSAGES.map((m) => [m[0], m]));
  const SUNDAY = SUNDAY_IDS.map((id) => { const [, by, , t, text] = byId[id]; return [by, t.slice(11, 16).replace(":", "."), tr(text)]; });

  // One multi-hop query per task ("solve at once"). Aliases are English on purpose: it is code.
  const QUESTIONS = [
    { id: "q1", label: L("🧣 Missä on TJ:n huivi?", "🧣 Where is the CEO's scarf?"), cypher: `MATCH p = (ceo:Person {key: 'Tuula'})-[hs:HANDED*1..8]->(now)
WHERE all(h IN hs WHERE h.item = 'scarf')
  AND all(i IN range(0, size(hs) - 2) WHERE hs[i].t < hs[i + 1].t)
  AND NOT (now)-[:HANDED {item: 'scarf'}]->()
MATCH (e:Evidence)-[:MENTIONS]->(scarf:Item {key: 'scarf'})
WHERE e.id IN [h IN hs | h.ev]
RETURN now.name AS scarf_now, length(p) AS hops, p,
       collect(e) AS evidence, scarf` },
    { id: "q2", label: L("🕚 Kuka valehtelee kotiinlähdöstä?", "🕚 Who is lying about going home?"), cypher: `MATCH (p:Person)-[:CLAIMS]->(c:Claim {topic: 'went_home'})
OPTIONAL MATCH (e:Evidence)-[:SHOWS]->(p)
WHERE e.t > c.left_at + duration('PT30M')
WITH p, c, e ORDER BY e.t
WITH p, c, collect(e) AS contradictions
RETURN p.name AS who, substring(toString(c.left_at), 11, 5) AS claims_left,
       size(contradictions) = 0 AS holds, p, c, contradictions
ORDER BY holds, who` },
    { id: "q5", label: L("🚒 Miksi palokunta kävi toimistolla?", "🚒 Why did the fire brigade come to the office?"), cypher: `MATCH (report:Evidence {kind: 'fire_report'})-[:AT]->(sauna:Place),
      (report)-[:SHOWS]->(p:Person)
WITH report, sauna, collect(p) AS present
MATCH (e:Evidence)-[:SHOWS]->(x:Person)
WHERE x IN present AND e.t >= report.t - duration('PT30M')
  AND e.t <= report.t + duration('PT30M')
MATCH (e)-[:AT]->(pl:Place)
WITH report, sauna, present, e, pl ORDER BY e.t
RETURN report, sauna, present, collect(DISTINCT {e: e, pl: pl}) AS timeline` },
    { id: "q3", label: L("🎤 Kenen idea jatkot oikeasti oli?", "🎤 Whose idea was the after-party, really?"), cypher: `MATCH (shout:Message {id: 'M4'})
MATCH p = (shout)-[:REPLY_TO|INSPIRED_BY*1..10]->(root:Message)
WHERE NOT (root)-[:REPLY_TO|INSPIRED_BY]->()
MATCH (root)-[:SENT_BY]->(who:Person)
RETURN who.name AS root_cause, who.role AS role, length(p) AS hops, p, who,
       [m IN nodes(p) | [(m)-[:SENT_BY]->(x) | x][0]] AS senders` },
    { id: "q4", label: L("📱 Kuka lähetti viestin Maken nimissä?", "📱 Who posted in Make's name?"), cypher: `MATCH (msg:Message {id: 'Y1'})-[:SENT_BY]->(as_person:Person)
MATCH p = (msg)-[:SENT_FROM]->(device:Item)-[:IN]->(coat:Item)
MATCH (:Person)-[h:HANDED {item: 'coat'}]->(holder:Person)
WHERE h.t < msg.t
WITH msg, as_person, p, h, holder ORDER BY h.t DESC LIMIT 1
OPTIONAL MATCH (alibi:Evidence)-[:SHOWS]->(as_person)
WHERE alibi.t > h.t AND alibi.t < msg.t
RETURN as_person.name AS sent_as, holder.name AS really, p, h, holder,
       collect(alibi) AS alibi, msg, as_person` },
  ];
  return { STEPS, SUNDAY, QUESTIONS };
}
