import { drawRoutes } from "./routes.js";

const byId = (id) => document.getElementById(id);
const fieldIds = new Array("month", "days", "budget", "destination", "sort");
const fields = Object.fromEntries(fieldIds.map((id) => new Array(id, byId(id))));
const number = new Intl.NumberFormat("zh-TW");
const taipei = new Intl.DateTimeFormat("zh-TW", {
  timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

let APP_DATA = {
  updated: new Date().toISOString(),
  exchange: { rate: 33.02, captured: "" },
  destinations: {},
  records: new Array()
};
let places = {};
let records = new Map();
const flightCityCodes = new Map();
const quotePrefix = "khh-direct-quote-v2:";

function getUpcomingMonths(count = 12) {
  const list = new Array();
  const now = new Date();
  let y = now.getFullYear();
  let m = now.getMonth() + 2;
  if (m > 12) { y += 1; m -= 12; }
  for (let i = 0; i < count; i++) {
    const val = y + "-" + String(m).padStart(2, "0");
    list.push(val);
    m += 1;
    if (m > 12) { y += 1; m = 1; }
  }
  return list;
}

const upcomingMonths = getUpcomingMonths(12);
let search = { month: upcomingMonths.at(0), days: 5, budget: null };
let activePriceRecord;

const priceDialog = byId("price-dialog");
const priceForm = byId("price-form");
const priceDate = byId("price-date");
const flightTotal = byId("flight-total");
const hotelTotal = byId("hotel-total");

function money(amount) {
  return amount === null || amount === undefined ? "待查價" : "NT$ " + number.format(Math.round(amount));
}

function date(iso) {
  const parts = iso.split("-");
  return parts.at(0) + "/" + Number(parts.at(1)) + "/" + Number(parts.at(2));
}

function shortDate(iso) {
  return date(iso).slice(5);
}

function monthLabel(value) {
  const parts = value.split("-");
  return parts.at(0) + " 年 " + Number(parts.at(1)) + " 月";
}

function timestamp(value) {
  if (!value) return "";
  return taipei.format(new Date(value)) + " 台灣時間";
}

function addDays(iso, days) {
  return new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10);
}

function lastDay(month) {
  const parts = month.split("-").map(Number);
  return new Date(Date.UTC(parts.at(0), parts.at(1), 0)).toISOString().slice(0, 10);
}

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && addDays(value, 0) === value;
}

function node(tag, value, className) {
  const element = document.createElement(tag);
  if (value) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function option(select, value, label) {
  const item = node("option", label);
  item.value = value;
  select.append(item);
}

function sourceLink(url, label) {
  const link = node("a", label);
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}
function flightAmount(record) {
  if (Number.isFinite(record.priceTwd) && record.priceTwd > 0) return record.priceTwd;
  if (Number.isFinite(record.priceUsd) && record.priceUsd > 0) {
    const rate = record.exchange?.rate ?? APP_DATA.exchange.rate;
    return Math.round(record.priceUsd * rate);
  }
  return null;
}

function recordId(record) {
  return record.airport + "-" + record.start + "-" + record.end;
}

function quoteKey(record) {
  return quotePrefix + recordId(record);
}

function savedQuote(record) {
  try {
    const quote = JSON.parse(localStorage.getItem(quoteKey(record)));
    if (quote && Number.isSafeInteger(quote.flight) && quote.flight > 0 &&
        Number.isSafeInteger(quote.hotel) && quote.hotel >= 0 &&
        typeof quote.savedAt === "string") return quote;
  } catch {}
  return null;
}

function recordForDate(airport, start, days) {
  const record = { airport, start, end: addDays(start, days - 1), days };
  return records.get(recordId(record)) ?? record;
}

function getBestCandidateForAirport(airport) {
  const exactMatches = new Array();
  const sameMonthMatches = new Array();

  for (const record of records.values()) {
    if (record.airport !== airport) continue;
    if (record.start.startsWith(search.month)) {
      if (record.days === search.days) exactMatches.push(record);
      else sameMonthMatches.push(record);
    }
  }

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(quotePrefix)) continue;
      const match = key.slice(quotePrefix.length).match(/^([A-Z]{3})-(\d{4}-\d{2}-\d{2})-(\d{4}-\d{2}-\d{2})$/);
      if (!match) continue;
      const code = match.at(1);
      const start = match.at(2);
      const end = match.at(3);
      if (code === airport && start.startsWith(search.month) && end === addDays(start, search.days - 1)) {
        const rec = recordForDate(airport, start, search.days);
        if (savedQuote(rec)) exactMatches.push(rec);
      }
    }
  } catch {}

  if (exactMatches.length > 0) {
    const items = exactMatches.map((r) => priceItem(r, false)).sort(lowestFirst);
    return { ...items.at(0), alternatives: items.slice(1) };
  }

  if (sameMonthMatches.length > 0) {
    const adapted = sameMonthMatches.map((r) => {
      const customRec = {
        ...r,
        days: search.days,
        end: addDays(r.start, search.days - 1),
        isEstimatedDays: true
      };
      return priceItem(customRec, true);
    }).sort(lowestFirst);
    return { ...adapted.at(0), alternatives: adapted.slice(1) };
  }

  const place = places[airport];
  const fallbackStart = search.month + "-10";
  const baseUsd = place.baseFlightUsd ?? 300;
  const fallbackRec = {
    airport,
    start: fallbackStart,
    end: addDays(fallbackStart, search.days - 1),
    days: search.days,
    priceTwd: Math.round(baseUsd * (APP_DATA.exchange?.rate ?? 33)),
    airline: place.defaultAirline ?? "直飛航班",
    captured: APP_DATA.updated,
    isBaseEstimate: true
  };
  return priceItem(fallbackRec, true);
}
function flightQuoteUrl(record) {
  const url = new URL("https://trip.com");
  const cityCode = flightCityCodes.get(record.airport) ?? record.airport;
  const params = {
    dcity: "KHH", acity: cityCode, ddate: record.start, rdate: record.end,
    class: "Y", triptype: "RT", quantity: "1", childqty: "0", babyqty: "0",
    sort: "price", locale: "zh-TW", curr: "TWD"
  };
  for (const entry of Object.entries(params)) url.searchParams.set(entry.at(0), entry.at(1));
  return url.toString();
}

function hotelQuoteUrl(record, stay, preferProperty = false) {
  const place = places[record.airport];
  const target = (preferProperty && stay?.url && stay.url.includes("/hotels/")) ? stay.url : (place.cityUrl || "https://trip.com");
  const url = new URL(target.startsWith("http") ? target : "https://trip.com");
  const params = { checkIn: record.start, checkOut: record.end, adult: "1", children: "0", crn: "1", locale: "zh-TW", curr: "TWD" };
  for (const entry of Object.entries(params)) {
    url.searchParams.set(entry.at(0), entry.at(1));
  }
  return url.toString();
}

function packageQuoteUrl(record) {
  const place = places[record.airport];
  const cityCode = flightCityCodes.get(record.airport) ?? record.airport;
  const url = new URL("https://trip.com");
  const destName = place.name.split("（").at(0).split("／").at(0);
  const params = {
    adult: "1", child: "0", infants: "0",
    dCityCode: "KHH", dportCode: "KHH", aCityCode: cityCode, aportCode: record.airport,
    tripWay: "round-trip", classType: "y", dDate: record.start, rDate: record.end,
    iDate: record.start, oDate: record.end, room: "1",
    sourceFrom: "IBUdefault", destinationName: destName,
    isOversea: "true", locale: "zh-TW", curr: "TWD", includeBaggage: "true",
  };
  for (const entry of Object.entries(params)) url.searchParams.set(entry.at(0), entry.at(1));
  return url.toString();
}

function bookingUrls({ record, stay, quote }) {
  return {
    flight: flightQuoteUrl(record),
    hotel: hotelQuoteUrl(record, stay, !quote),
    package: packageQuoteUrl(record),
  };
}

function bookingPrice(url, amount, action) {
  const link = sourceLink(url);
  link.className = "booking-price";
  link.append(
    node("span", money(amount), "cell-value num"),
    node("span", action, "booking-action"),
  );
  return link;
}

function getStay(record) {
  return record.stay ?? places[record.airport]?.stay ?? null;
}

function priceItem(record, isAdapted = false) {
  const stay = getStay(record);
  const quote = savedQuote(record);
  const amount = quote?.flight ?? flightAmount(record);
  const nights = record.days - 1;
  const nightly = stay?.nightly ?? 1800;
  const stayCost = quote?.hotel ?? (amount !== null ? nightly * nights : null);
  const total = amount !== null && stayCost !== null ? amount + stayCost : null;
  return { record, stay, amount, nights, nightly, stayCost, total, quote, isAdapted };
}
function buildDetails(item) {
  const { record, stay, amount, nights, nightly, quote, isAdapted } = item;
  const grid = node("div", "", "details-grid");

  const flight = node("div");
  flight.append(node("h3", quote ? "手動登錄航班" : "直飛航班參考"));
  if (record.outbound && record.inbound && !isAdapted) {
    flight.append(
      node("p", "去程 " + shortDate(record.start) + " " + record.outbound.number + " · " + record.outbound.time),
      node("p", "回程 " + shortDate(record.end) + " " + record.inbound.number + " · " + record.inbound.time),
    );
  } else {
    flight.append(node("p", "參考日期：" + date(record.start) + " 出發，" + date(record.end) + " 回程（" + record.days + " 天）"));
  }
  flight.append(
    node("p", "航空公司：" + (record.airline || "高雄直飛航空")),
    node("p", "價格更新時間：" + timestamp(record.captured || APP_DATA.updated)),
    sourceLink(flightQuoteUrl(record), "在 Trip.com 查此日期即時機票")
  );

  const hotel = node("div");
  hotel.append(node("h3", "住宿參考"));
  if (stay) {
    hotel.append(
      node("p", stay.name + "・" + stay.area + (stay.star ? "・" + stay.star + " 星" : "")),
      node("p", "參考每晚含稅約 " + money(nightly) + "，共 " + nights + " 晚。"),
    );
  } else {
    hotel.append(node("p", "以當地 3 星級飯店平均每晚 " + money(nightly) + " 試算。"));
  }
  hotel.append(sourceLink(hotelQuoteUrl(record, stay, true), "在 Trip.com 查同日期住宿"));

  const price = node("div");
  price.append(node("h3", "總價計算明細"));
  price.append(
    node("p", money(amount) + "（來回機票） + " + money(nightly) + " × " + nights + " 晚 = " + money(item.total)),
    node("p", isAdapted ? "註：依該月低價基準自動換算 " + record.days + " 天行程，實際價格請點選訂購連結確認。" : "註：已核實該日期組合之收錄報價。")
  );

  grid.append(flight, hotel, price);
  return grid;
}

function dataCell(label, className) {
  const cell = node("td", "", className);
  if (label) cell.dataset.label = label;
  return cell;
}

function buildRow(item) {
  const { record, amount, nights, nightly, stayCost, total, quote, isAdapted } = item;
  const place = places[record.airport];
  const urls = bookingUrls(item);
  const row = node("tr", "", "result");

  const destination = dataCell();
  const name = node("div", "", "destination-cell");
  const dates = node("div");
  dates.append(
    node("strong", place.name),
    node("span", shortDate(record.start) + "–" + shortDate(record.end) + " · " + place.region, "cell-note")
  );
  if (place.routeNote) dates.append(node("span", place.routeNote, "cell-note"));
  name.append(node("span", record.airport, "airport"), dates);
  destination.append(name);

  const ticket = dataCell("來回機票");
  ticket.append(bookingPrice(urls.flight, amount, "訂購機票"));
  ticket.append(node("span", quote ? "手動更新報價" : (record.airline || "直飛航班"), "cell-note"));

  const bag = dataCell("托運行李");
  bag.append(node("span", "去回程皆含", "bag"));
  bag.append(node("span", "依訂購頁為準", "cell-note"));

  const hotel = dataCell("住宿試算");
  hotel.append(bookingPrice(urls.hotel, stayCost, "訂購住宿"));
  hotel.append(node("span", quote ? nights + " 晚含稅總價" : money(nightly) + "／晚 × " + nights + " 晚", "cell-note"));

  const totalCell = dataCell("總價估算", "total");
  const detailRow = node("tr", "", "details");
  detailRow.id = "details-" + record.airport;
  detailRow.hidden = true;

  const button = node("button", "價格明細", "detail-button");
  button.type = "button";
  button.addEventListener("click", () => {
    detailRow.hidden = !detailRow.hidden;
    button.textContent = detailRow.hidden ? "價格明細" : "收合明細";
  });

  const updateButton = node("button", "更新價格", "detail-button update-price");
  updateButton.type = "button";
  updateButton.addEventListener("click", () => openPriceEditor(record));

  totalCell.append(node("strong", money(total), "cell-value num"));
  if (quote) totalCell.append(node("span", "手動更新 · " + timestamp(quote.savedAt), "cell-note"));
  else if (isAdapted) totalCell.append(node("span", "同月基準自動試算", "cell-note"));
  else totalCell.append(node("span", "已核實快照 · " + date(record.captured.slice(0, 10)), "cell-note"));

  const packageLink = sourceLink(urls.package, "訂購機＋酒");
  packageLink.className = "package-booking";
  totalCell.append(packageLink);

  const actions = node("div", "", "row-actions");
  actions.append(button, updateButton);
  totalCell.append(actions);

  const detailCell = node("td");
  detailCell.colSpan = 5;
  detailCell.append(buildDetails(item));
  detailRow.append(detailCell);

  row.append(destination, ticket, bag, hotel, totalCell);
  return new Array(row, detailRow);
}
function lowestFirst(left, right) {
  return (left.total ?? Infinity) - (right.total ?? Infinity);
}

function compareRows(left, right) {
  if (left.total === null && right.total !== null) return 1;
  if (right.total === null && left.total !== null) return -1;
  const priceOrder = fields.sort.value === "desc" ? right.total - left.total : left.total - right.total;
  return priceOrder || places[left.record.airport].name.localeCompare(places[right.record.airport].name, "zh-TW");
}

function render() {
  const airports = Object.keys(places).filter((airport) => !fields.destination.value || airport === fields.destination.value);
  const best = airports.map((airport) => getBestCandidateForAirport(airport));
  const rows = best.filter(({ total }) => total === null || search.budget === null || total <= search.budget).sort(compareRows);

  byId("result-rows").replaceChildren(...rows.flatMap(buildRow));
  byId("table-wrap").hidden = !rows.length;
  byId("empty").hidden = Boolean(rows.length);
  byId("result-count").hidden = false;
  byId("result-count").textContent = rows.length + " 航點";
  byId("total-header").setAttribute("aria-sort", fields.sort.value === "asc" ? "ascending" : "descending");

  const parts = new Array(monthLabel(search.month), search.days + " 天 " + (search.days - 1) + " 夜");
  if (search.budget !== null) parts.push("預算 " + money(search.budget) + " 內");
  parts.push("共 " + rows.length + " 個直飛航點依總價排序");
  byId("result-summary").textContent = parts.join(" · ");

  if (!rows.length) {
    byId("empty-title").textContent = "目前所有航點總價皆超過設定預算";
    byId("empty-copy").textContent = "可放寬或取消預算上限，重新檢視所有航點排序。";
    byId("empty-action").textContent = "取消預算上限";
    byId("empty-action").hidden = false;
  }
}

function updatePriceTally() {
  const flight = flightTotal.valueAsNumber;
  const hotel = hotelTotal.valueAsNumber;
  byId("price-tally").textContent = flightTotal.validity.valid && hotelTotal.validity.valid
    ? "機票與住宿合計 " + money(flight + hotel)
    : "填好兩個金額後會顯示合計。";
}

function configurePriceEditor(record) {
  activePriceRecord = record;
  const place = places[record.airport];
  const stay = getStay(record);
  const quote = savedQuote(record);
  byId("price-trip").textContent = place.name + " · " + date(record.start) + "–" + date(record.end);
  byId("flight-quote").href = flightQuoteUrl(record);
  byId("hotel-quote").href = hotelQuoteUrl(record, stay);
  byId("package-quote").href = packageQuoteUrl(record);
  byId("hotel-label").textContent = "住宿 " + (record.days - 1) + " 晚含稅總價";
  flightTotal.value = quote?.flight ?? "";
  hotelTotal.value = quote?.hotel ?? "";
  byId("confirm-bags").checked = false;
  byId("price-reset").hidden = !quote;
  updatePriceTally();
}

function openPriceEditor(record) {
  priceForm.reset();
  priceDate.min = search.month + "-01";
  priceDate.max = lastDay(search.month);
  priceDate.value = record.start;
  configurePriceEditor(record);
  priceDialog.showModal();
}

function savePriceQuote(quote) {
  const record = activePriceRecord;
  if (!record) return;
  try {
    if (quote) localStorage.setItem(quoteKey(record), JSON.stringify(quote));
    else localStorage.removeItem(quoteKey(record));
  } catch {}
  priceDialog.close();
  render();
}

async function init() {
  try {
    const res = await fetch("./prices.json?t=" + Date.now());
    if (res.ok) APP_DATA = await res.json();
  } catch (err) {
    console.error("無法讀取 prices.json", err);
  }

  places = APP_DATA.destinations || {};
  const rawRecords = APP_DATA.records || new Array();
  records = new Map(rawRecords.map((r) => new Array(recordId(r), r)));

  for (const record of records.values()) {
    if (!record.url) continue;
    try {
      const cityCode = new URL(record.url).searchParams.get("acity");
      if (cityCode) flightCityCodes.set(record.airport, cityCode);
    } catch {}
  }

  for (const m of upcomingMonths) option(fields.month, m, monthLabel(m));
  for (let days = 2; days <= 14; days += 1) option(fields.days, days, days + " 天 " + (days - 1) + " 夜");
  for (const region of new Set(Object.values(places).map((p) => p.region))) {
    const group = node("optgroup");
    group.label = region;
    for (const entry of Object.entries(places)) {
      const airport = entry.at(0);
      const place = entry.at(1);
      if (place.region === region) option(group, airport, place.name + "（" + airport + "）");
    }
    fields.destination.append(group);
  }

  fields.month.value = search.month;
  fields.days.value = search.days;
  byId("route-total").textContent = Object.keys(places).length + " 個境外直飛航點 · 支援全年 12 個月即時總價排序";
  byId("snapshot-time").textContent = "系統最後自動更新：" + timestamp(APP_DATA.updated) + "（參考匯率 1 USD = " + APP_DATA.exchange.rate + " TWD）。";

  byId("search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    search = { month: fields.month.value, days: Number(fields.days.value), budget: fields.budget.value === "" ? null : fields.budget.valueAsNumber };
    render();
  });
  fields.destination.addEventListener("change", render);
  fields.sort.addEventListener("change", render);
  byId("empty-action").addEventListener("click", () => { fields.budget.value = ""; search.budget = null; render(); });
  byId("price-close").addEventListener("click", () => priceDialog.close());
  byId("price-reset").addEventListener("click", () => savePriceQuote(null));
  priceDate.addEventListener("change", () => {
    if (activePriceRecord && validDate(priceDate.value)) {
      configurePriceEditor(recordForDate(activePriceRecord.airport, priceDate.value, search.days));
    }
  });
  priceForm.addEventListener("input", updatePriceTally);
  priceForm.addEventListener("submit", (e) => {
    e.preventDefault();
    savePriceQuote({ flight: flightTotal.valueAsNumber, hotel: hotelTotal.valueAsNumber, savedAt: new Date().toISOString() });
  });

  render();
  drawRoutes(byId("routes"));
}

init();
const notifyBtn = byId("open-notify-btn");
const notifyDialog = byId("notify-dialog");
const notifyClose = byId("notify-close");
if (notifyBtn && notifyDialog) {
  notifyBtn.addEventListener("click", () => notifyDialog.showModal());
  notifyClose?.addEventListener("click", () => notifyDialog.close());
  for (const btn of document.querySelectorAll(".copy-topic")) {
    btn.addEventListener("click", async () => {
      const topic = btn.dataset.topic;
      try {
        await navigator.clipboard.writeText(topic);
        byId("copy-feedback").textContent = "已複製頻道代碼「" + topic + "」！請打開 ntfy App 貼上訂閱。";
      } catch {
        byId("copy-feedback").textContent = "請手動輸入頻道代碼：" + topic;
      }
    });
  }
}
