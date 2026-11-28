# Demo video script (about 90 s, limit 2 min)

Page: https://panualaluusua.fi/relate-pikkujoulu-rashomon/

Record in Chrome at 1440×900 (or 1280×800), zoom 100 %. Load the page once beforehand so the WASM is cached, then
reload right before recording so the engine room starts clean. Optional: DevTools docked at the bottom with the
**Network** tab open, to show that nothing new is requested.

| Time | On screen | Voice-over / caption |
|---|---|---|
| 0–8 s | Hero "What on earth happened at the office party?" and the Sunday group chat. The dark graph stage is empty; the strip under it shows a green dot, "Relate 1.4.0 · WASM", 0 nodes, 0 network requests. | "Sunday morning. Eight colleagues, eight versions of Friday night, and the CEO's scarf is missing." |
| 8–18 s | Click **🎄 Load Fiktio Ltd's office party**. Nodes pop in step by step while the strip flashes each `CREATE`. Glance at DevTools Network: nothing new. | "Every receipt, photo, door log and chat message goes into a real graph database, Relate, running inside this browser tab. Zero network requests." |
| 18–36 s | **🧣 Where's the CEO's scarf?** Press **🤯 Remember harder!** five times. Each press: a glowing dot travels one relationship, the caption shows the exact pattern Relate matched (`(cur)-[h:HANDED {item: 'scarf'}]->(next)` → 1 row, ~1 ms), and a memory appears in the trail. | "Remembering is hard. A graph database walks one relationship at a time: cloakroom, Make, the intern, the karaoke mic stand… the lost-and-found box." |
| 36–48 s | **🕚 Who is lying about going home?** Press a few times: claims light up, contradicting receipts turn red, Sanna turns green. | "Three people say they left early. Two of them have receipts from after midnight." |
| 48–60 s | **📱 Who posted in Make's name?** Press: Slack message → `SENT_FROM` → work phone → `IN` → coat → `HANDED` → Onni turns red, while Make's own taxi receipt ("no coat, −6 °C") turns him green. | "Who promised everyone a pay rise at 3 a.m.? Not Make. His phone was in the coat he lent to Onni." |
| 60–70 s | **🎤 Whose after-party idea was it?** Click **⚡ Let Relate solve it in one query**: the whole chain lights up back to the CEO's own e-mail. | "Or skip the remembering: one multi-hop query, a few milliseconds. It was the CEO's idea all along." |
| 70–82 s | **🤖 How would an AI agent use this?** The agent runs `get_schema` and four `read_cypher` calls, then writes a memo for HR. | "Same graph, now as an agent's memory. Every line of its memo comes from a query, not from a guess." |
| 82–90 s | Click the strip to open the **Engine room** for a second: timings, plan cache, `PROFILE`. End frame: "Relate · WebAssembly · 0 network requests" and the repo URL. | "Reconciling conflicting accounts is what audits, postmortems and investigations are made of. Here it runs entirely on your machine." |

## Optional beats

- **Add a clue:** Engine room → *Write your own Cypher query* → **➕ New tip: Sanna at the hot-dog kiosk at 01:10**,
  then reopen "Who is lying about going home?". Sanna turns red too.
- **Finnish:** the FI/EN toggle at the top right reloads the whole graph in Finnish.

## Shot checklist

- Keep the caption above the graph and the strip under it in frame; they show what Relate ran on every press.
- All people, places and the company are fictional. Keep it that way in any post text.
