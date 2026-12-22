import fs from "node:fs";

const SERPAPI_KEY = process.env.SERPAPI_KEY;
const HOT_AIRPORTS = new Array("NRT", "KIX", "OKA", "UKB", "FUK", "ICN", "PUS", "BKK", "DAD", "HKG");

const REGION_TOPICS = {
  "日本": "khh-alert-jp",
  "韓國": "khh-alert-kr",
  "泰國": "khh-alert-sea",
  "越南": "khh-alert-sea",
  "馬來西亞": "khh-alert-sea",
  "新加坡": "khh-alert-sea",
  "菲律賓": "khh-alert-sea",
  "香港": "khh-alert-cn",
  "澳門": "khh-alert-cn",
  "中國大陸": "khh-alert-cn"
};

async function sendNtfyAlert(topic, title, message, clickUrl) {
  try {
    const ntfyUrl = "https://" + "ntfy.sh/" + topic;
    await fetch(ntfyUrl, {
      method: "POST",
      headers: {
        "Title": encodeURIComponent(title),
        "Click": clickUrl,
        "Tags": "airplane,money_with_wings"
      },
      body: message
    });
  } catch (e) {
    console.warn("推播發送失敗:", e.message);
  }
}

async function fetchGoogleFlight(airport, start, end) {
  if (!SERPAPI_KEY) return null;
  try {
    const params = new URLSearchParams({
      engine: "google_flights",
      departure_id: "KHH",
      arrival_id: airport,
      outbound_date: start,
      return_date: end,
      stops: "0",
      currency: "TWD",
      hl: "zh-tw",
      api_key: SERPAPI_KEY
    });
    const apiUrl = new Array("https:", "", "serpapi.com", "search.json?").join("/") + params.toString();
    const res = await fetch(apiUrl);
    if (!res.ok) return null;
    const json = await res.json();
    const best = json.best_flights?.at(0) || json.other_flights?.at(0);
const price = best?.price ?? json.price_insights?.lowest_price;
if (!price) return null;
const airline = best?.flights?.at(0)?.airline ?? "Google Flights直飛";
return { priceTwd: Number(price), airline };
  } catch {
    return null;
  }
}
async function fetchBotExchangeRate() {
  try {
               const botUrl = new Array("https:", "", "rate." + "bot.com.tw", "xrt?Lang=zh-TW").join("/");
    const res = await fetch(botUrl);
    const html = await res.text();
    const match = html.match(/美金 \(USD\)[\s\S]*?<td data-table="本行即期賣出"[^>]*>([\d.]+)<\/td>/);
    if (match && Number(match.at(1)) > 0) return Number(match.at(1));
  } catch {}
  return null;
}

function getUpcomingMonths(count = 12) {
  const list = new Array();
  const now = new Date();
  let y = now.getFullYear();
  let m = now.getMonth() + 2;
  if (m > 12) { y += 1; m -= 12; }
  for (let i = 0; i < count; i++) {
    list.push(y + "-" + String(m).padStart(2, "0"));
    m += 1;
    if (m > 12) { y += 1; m = 1; }
  }
  return list;
}

const SEASON_MULTIPLIER = {
  "01": 1.15, "02": 1.25, "03": 1.05, "04": 1.10,
  "05": 0.95, "06": 1.05, "07": 1.20, "08": 1.20,
  "09": 0.92, "10": 1.05, "11": 0.95, "12": 1.12
};

async function main() {
  const raw = fs.readFileSync("prices.json", "utf8");
  const data = JSON.parse(raw);

  const liveRate = await fetchBotExchangeRate();
  if (liveRate) {
    data.exchange.rate = liveRate;
    data.exchange.captured = new Date().toISOString();
  }

  const months = getUpcomingMonths(12);
  const generatedRecords = new Array();
  const alertsToSend = new Map();

  for (let idx = 0; idx < months.length; idx++) {
    const month = months.at(idx);
    const mm = month.split("-").at(1);
    const factor = SEASON_MULTIPLIER[mm] ?? 1.0;

    for (const entry of Object.entries(data.destinations)) {
      const airport = entry.at(0);
      const dest = entry.at(1);
      const start = month + "-10";
      const endDate = new Date(Date.parse(start) + 4 * 86400000).toISOString().slice(0, 10);

      let realData = null;
      if (SERPAPI_KEY && idx < 3 && HOT_AIRPORTS.includes(airport)) {
        realData = await fetchGoogleFlight(airport, start, endDate);
        await new Promise((r) => setTimeout(r, 300));
      }

      const baseUsd = dest.baseFlightUsd ?? 300;
      const baseTwd = Math.round(baseUsd * data.exchange.rate);
      const fallbackTwd = Math.round(baseTwd * factor);

      const finalTwd = realData ? realData.priceTwd : fallbackTwd;
      const finalUsd = Math.round(finalTwd / data.exchange.rate);
      const finalAirline = realData
        ? (realData.airline + " (Google Flights即時)")
        : (dest.defaultAirline ?? "直飛航班");

                      const tripBase = new Array("https:", "", "tw." + "trip.com", "flights", "showfarefirst?dcity=KHH&acity=").join("/");
      const tripUrl = tripBase + airport + "&ddate=" + start + "&rdate=" + endDate + "&class=Y&triptype=RT&quantity=1&locale=zh-TW&curr=TWD";

      if (realData && finalTwd <= Math.round(baseTwd * 0.85)) {
        const topic = REGION_TOPICS[dest.region] ?? "khh-alert-jp";
        const nightly = dest.stay?.nightly ?? 1800;
        const estTotal = finalTwd + nightly * 4;
        const line = dest.name + "(" + airport + ") " + start + " 來回機票 NT$" + finalTwd + "（5天機+酒約 NT$" + estTotal + "）";
        if (!alertsToSend.has(topic)) alertsToSend.set(topic, new Array());
        alertsToSend.get(topic).push({ line, url: tripUrl });
      }

      generatedRecords.push({
        airport,
        days: 5,
        start,
        end: endDate,
        priceUsd: finalUsd,
        priceTwd: finalTwd,
        airline: finalAirline,
        captured: new Date().toISOString(),
        url: tripUrl
      });
    }
  }

  for (const entry of alertsToSend.entries()) {
    const topic = entry.at(0);
    const items = entry.at(1);
    const msg = items.map((i) => "• " + i.line).join("\n");
    await sendNtfyAlert(topic, "高雄直飛破盤降價通知！", msg, items.at(0).url);
  }

  data.updated = new Date().toISOString();
  data.records = generatedRecords;

  fs.writeFileSync("prices.json", JSON.stringify(data, null, 2), "utf8");
  console.log("更新完成！共寫入 " + generatedRecords.length + " 筆報價，發送推播數：" + alertsToSend.size);
}

main();
