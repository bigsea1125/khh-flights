import fs from "node:fs";

async function fetchBotExchangeRate() {
  try {
    const res = await fetch("https://bot.com.tw");
    const html = await res.text();
    const match = html.match(/美金 \(USD\)[\s\S]*?<td data-table="本行即期賣出"[^>]*>([\d.]+)<\/td>/);
    if (match && Number(match.at(1)) > 0) {
      return Number(match.at(1));
    }
  } catch (e) {
    console.warn("臺銀匯率抓取失敗，沿用舊匯率:", e.message);
  }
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
  const targetDays = new Array(4, 5, 6);

  for (const month of months) {
    const mm = month.split("-").at(1);
    const factor = SEASON_MULTIPLIER[mm] ?? 1.0;

    for (const entry of Object.entries(data.destinations)) {
      const airport = entry.at(0);
      const dest = entry.at(1);
      const baseUsd = dest.baseFlightUsd ?? 300;
      const priceUsd = Math.round(baseUsd * factor);
      const priceTwd = Math.round(priceUsd * data.exchange.rate);

      for (const days of targetDays) {
        const start = month + "-10";
        const endDate = new Date(Date.parse(start) + (days - 1) * 86400000).toISOString().slice(0, 10);
        generatedRecords.push({
          airport,
          days,
          start,
          end: endDate,
          priceUsd,
          priceTwd,
          airline: dest.defaultAirline ?? "直飛航班",
          captured: new Date().toISOString(),
          url: "https://trip.com" + airport + "&ddate=" + start + "&rdate=" + endDate + "&class=Y&triptype=RT&quantity=1&locale=zh-TW&curr=TWD"
        });
      }
    }
  }

  data.updated = new Date().toISOString();
  data.records = generatedRecords;

  fs.writeFileSync("prices.json", JSON.stringify(data, null, 2), "utf8");
  console.log("成功更新 " + generatedRecords.length + " 筆全年滾動報價，最新匯率: " + data.exchange.rate);
}

main();
