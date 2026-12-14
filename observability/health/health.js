const httpDuration = "http_server_request_duration_seconds";
const busMessages = "gc_bus_messages_total";
const busProcess = "gc_bus_process_duration_milliseconds";
const busInflight = "gc_bus_inflight";
const operations = "gc_operation_duration_milliseconds";
const database = "db_client_operation_duration_seconds";

// One window for every figure, so a rate and the percentile beside it describe the same requests.
// Five minutes keeps a quiet local stack from dropping to "idle" between two clicks.
const span = "5m";

// SignalR hubs hold a WebSocket open for minutes and record that as one request,
// and the health probe is not user traffic: both stay out of the HTTP figures.
const http = `http_route!~"/hubs/.*|/api/health"`;
const httpFailed = `${http},http_response_status_code=~"5.."`;

// Always shown. Games add themselves as soon as they report.
const coreServices = ["Gateway", "Platform MS"];

const pinned = ["Users.Touch", "user.identity.changed"];

const history = { range: 3600, step: 60 };

const rate = (metric, selector = "") => `sum(rate(${metric}{${selector}}[${span}]))`;
const quantile = (metric, q, selector = "", by = "") =>
  `histogram_quantile(${q}, sum by (${[by, "le"].filter(Boolean).join(", ")}) (rate(${metric}_bucket{${selector}}[${span}])))`;
// "or ... * 0" keeps a series with no 5xx at 0 % instead of dropping it.
const ratio = (metric, failed, all, by = "") => {
  const group = by ? ` by (${by})` : "";
  const total = `sum${group} (rate(${metric}{${all}}[${span}]))`;
  return `(sum${group} (rate(${metric}{${failed}}[${span}])) or ${total} * 0) / ${total}`;
};

const queries = {
  httpRate: rate(`${httpDuration}_count`, http),
  httpErrors: ratio(`${httpDuration}_count`, httpFailed, http),
  httpP50: quantile(httpDuration, 0.5, http),
  httpP95: quantile(httpDuration, 0.95, http),
  httpP99: quantile(httpDuration, 0.99, http),
  busRate: rate(busMessages),
  busP95: quantile(busProcess, 0.95),
  busErrors: `sum(increase(${busMessages}{result="error"}[${span}]))`,
  inflight: `sum(${busInflight})`,
  serviceP95: quantile(httpDuration, 0.95, http, "service_name"),
  serviceErrors: ratio(`${httpDuration}_count`, httpFailed, http, "service_name"),
  serviceRate: `sum by (service_name) (rate(${httpDuration}_count{${http}}[${span}]))`,
  dbRate: rate(`${database}_count`),
  dbP95: quantile(database, 0.95),
  operationRate: `sum by (operation) (rate(${operations}_count[${span}]))`,
};

// Figures that carry an hour of history beside them.
const sparks = {
  "http-rate": queries.httpRate,
  "http-errors": queries.httpErrors,
  "http-p95": queries.httpP95,
  "bus-rate": queries.busRate,
  "bus-p95": queries.busP95,
  "db-p95": queries.dbP95,
};

async function prometheus(path, params) {
  const response = await fetch(`/prom/api/v1/${path}?` + new URLSearchParams(params));
  if (!response.ok) throw new Error("Prometheus " + response.status);
  const body = await response.json();
  if (body.status !== "success") throw new Error("Prometheus query failed");
  return body.data.result;
}

const query = (expression) => prometheus("query", { query: expression });

function numberOf(raw) {
  if (raw === undefined) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function scalar(result) {
  return result[0] ? numberOf(result[0].value[1]) : null;
}

function byLabel(result, label) {
  const values = new Map();
  for (const sample of result) {
    const key = sample.metric[label];
    const value = numberOf(sample.value[1]);
    if (key && value !== null) values.set(key, value);
  }
  return values;
}

// A latency or a ratio means nothing without traffic: say so rather than show a dash.
const idle = "idle";
const formatRate = (value) => (value === null ? "—" : value.toFixed(1));
const formatMs = (secondsOrMs, alreadyMs) => {
  if (secondsOrMs === null) return idle;
  const ms = alreadyMs ? secondsOrMs : secondsOrMs * 1000;
  return (ms < 10 ? ms.toFixed(1) : Math.round(ms).toString()) + " ms";
};
const formatPercent = (value) => (value === null ? idle : (value * 100).toFixed(1) + " %");
const formatCount = (value) => (value === null ? "—" : Math.round(value).toString());
const formatPerMin = (perSecond) => (perSecond === null ? "—" : (perSecond * 60).toFixed(0));

const text = (id, value, bad) => {
  const node = document.getElementById(id);
  node.textContent = value;
  node.classList.toggle("bad", Boolean(bad));
};

function renderServices(latency, errorRate, traffic) {
  const body = document.getElementById("services");
  body.replaceChildren();
  const reported = [...traffic.keys(), ...latency.keys(), ...errorRate.keys()].sort();
  for (const service of new Set([...coreServices, ...reported])) {
    const row = document.createElement("tr");
    const name = document.createElement("td");
    const p95 = document.createElement("td");
    const errorsCell = document.createElement("td");
    name.textContent = service.replace(/ MS$/, "");
    const ratioValue = errorRate.get(service) ?? null;
    p95.textContent = formatMs(latency.get(service) ?? null, false);
    errorsCell.textContent = formatPercent(ratioValue);
    if (ratioValue > 0) errorsCell.classList.add("bad");
    row.append(name, p95, errorsCell);
    body.append(row);
  }
}

function renderOperations(perSecond) {
  const list = document.getElementById("operations");
  list.replaceChildren();
  const extras = [...perSecond.keys()]
    .filter((name) => !pinned.includes(name))
    .sort((left, right) => perSecond.get(right) - perSecond.get(left))
    .slice(0, 8);
  for (const name of pinned.concat(extras)) {
    const row = document.createElement("div");
    const label = document.createElement("dt");
    const value = document.createElement("dd");
    label.textContent = name + " / min";
    value.textContent = formatPerMin(perSecond.get(name) ?? null);
    row.append(label, value);
    list.append(row);
  }
}

async function refresh() {
  const names = Object.keys(queries);
  const results = await Promise.all(names.map((name) => query(queries[name])));
  const r = Object.fromEntries(names.map((name, index) => [name, results[index]]));

  const httpTotal = scalar(r.httpRate);
  const httpErrorRatio = scalar(r.httpErrors);
  text("http-rate", formatRate(httpTotal));
  text("http-errors", formatPercent(httpErrorRatio), httpErrorRatio > 0);
  text("http-p50", formatMs(scalar(r.httpP50), false));
  text("http-p95", formatMs(scalar(r.httpP95), false));
  text("http-p99", formatMs(scalar(r.httpP99), false));

  const failedMessages = scalar(r.busErrors);
  text("bus-rate", formatRate(scalar(r.busRate)));
  text("bus-p95", formatMs(scalar(r.busP95), true));
  text("bus-errors", formatCount(failedMessages), failedMessages > 0);
  text("bus-inflight", formatCount(scalar(r.inflight)));

  renderServices(
    byLabel(r.serviceP95, "service_name"),
    byLabel(r.serviceErrors, "service_name"),
    byLabel(r.serviceRate, "service_name"),
  );
  renderOperations(byLabel(r.operationRate, "operation"));

  text("db-rate", formatRate(scalar(r.dbRate)));
  text("db-p95", formatMs(scalar(r.dbP95), false));
  document.getElementById("updated").textContent = "Updated " + new Date().toLocaleTimeString();
}

// How each chart labels its peak, in the unit of the figure it belongs to.
const sparkFormats = {
  "http-rate": (v) => formatRate(v) + " / s",
  "http-errors": formatPercent,
  "http-p95": (v) => formatMs(v, false),
  "bus-rate": (v) => formatRate(v) + " / s",
  "bus-p95": (v) => formatMs(v, true),
  "db-p95": (v) => formatMs(v, false),
};

const openCharts = new Set(JSON.parse(localStorage.getItem("health.charts") ?? "[]"));

// Each figure with history folds out a one-hour chart below its row. Open rows survive a reload.
function sparkline(id) {
  const row = document.getElementById(id).parentElement;
  let panel = row.nextElementSibling;
  if (panel?.classList.contains("chart")) return panel;

  panel = document.createElement("div");
  panel.className = "chart";
  panel.id = id + "-chart";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("spark");
  svg.setAttribute("viewBox", "0 0 100 20");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const caption = document.createElement("p");
  caption.className = "caption";
  panel.append(svg, caption);
  row.after(panel);

  row.classList.add("foldable");
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.setAttribute("aria-controls", panel.id);
  const setOpen = (open) => {
    panel.hidden = !open;
    row.setAttribute("aria-expanded", String(open));
    if (open) openCharts.add(id);
    else openCharts.delete(id);
    localStorage.setItem("health.charts", JSON.stringify([...openCharts]));
  };
  const toggle = () => setOpen(panel.hidden);
  row.addEventListener("click", toggle);
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggle();
    }
  });
  setOpen(openCharts.has(id));
  return panel;
}

// Points are placed on the hour's time axis; a gap (no traffic, service down) breaks the line.
function drawSpark(panel, id, values, start, end) {
  const svg = panel.querySelector("svg");
  const caption = panel.querySelector(".caption");
  const known = values.filter(([, v]) => v !== null).map(([, v]) => v);
  svg.replaceChildren();
  if (known.length === 0) {
    caption.textContent = "No traffic in the last hour";
    return;
  }
  const peak = Math.max(...known);
  caption.textContent = "Last hour · peak " + sparkFormats[id](peak);
  const top = peak || 1;
  const segments = [];
  let current = [];
  for (const [time, v] of values) {
    if (v === null) {
      if (current.length) segments.push(current);
      current = [];
      continue;
    }
    const x = ((time - start) / (end - start)) * 100;
    const y = 19 - (v / top) * 18;
    current.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  if (current.length) segments.push(current);
  for (const points of segments) {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    // A lone point still gets a visible dash.
    line.setAttribute("points", points.length === 1 ? `${points[0]} ${points[0]}` : points.join(" "));
    svg.append(line);
  }
}

async function refreshHistory() {
  const end = Math.floor(Date.now() / 1000);
  const start = end - history.range;
  await Promise.all(
    Object.entries(sparks).map(async ([id, expression]) => {
      const result = await prometheus("query_range", { query: expression, start, end, step: history.step });
      const samples = new Map((result[0]?.values ?? []).map(([time, raw]) => [Number(time), numberOf(raw)]));
      const values = [];
      for (let time = start; time <= end; time += history.step) {
        // query_range aligns on start, so keys match exactly.
        values.push([time, samples.get(time) ?? null]);
      }
      drawSpark(sparkline(id), id, values, start, end);
    }),
  );
}

renderServices(new Map(), new Map(), new Map());
renderOperations(new Map());

async function tick() {
  try {
    await refresh();
  } catch (error) {
    document.getElementById("updated").textContent = error.message;
  }
}

async function tickHistory() {
  try {
    await refreshHistory();
  } catch (error) {
    document.getElementById("updated").textContent = error.message;
  }
}

tick();
tickHistory();
setInterval(tick, 5000);
setInterval(tickHistory, 30000);
