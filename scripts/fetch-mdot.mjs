import { mkdir, writeFile } from "node:fs/promises";

const BASE = "https://mdotjboss.state.mi.us/MiDrive";
const headers = {
  Accept: "application/json",
  "User-Agent": "NEXUS-display GitHub Action (personal; +https://github.com/michaelemington-commits/nexus-display)"
};

async function getJson(url) {
  const response = await fetch(url, { headers });
  if (!response.ok) throw new Error(url + " " + response.status);
  return response.json();
}

async function mapPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

const cameras = await getJson(BASE + "/camera/AllForMap");
const incidents = await getJson(BASE + "/incidents/AllForMap");
const construction = await getJson(BASE + "/construction/AllForMap");
if (!Array.isArray(cameras) || cameras.length < 10) throw new Error("camera list too small");

let failed = 0;
const detailed = await mapPool(cameras, 12, async (camera) => {
  if (!camera || typeof camera.latitude !== "number" || typeof camera.longitude !== "number") return null;
  try {
    const info = await getJson(BASE + "/camera/getCameraInformation/" + encodeURIComponent(camera.id));
    const image = info && typeof info.link === "string" && info.link.indexOf("https://") === 0 ? info.link : "";
    if (!image) return null;
    return {
      id: camera.id,
      name: String(info.title || camera.title || "Camera").slice(0, 120),
      lat: camera.latitude,
      lon: camera.longitude,
      image
    };
  } catch (error) {
    failed += 1;
    return null;
  }
});

const cameraRows = detailed.filter(Boolean).sort((a, b) => String(a.id).localeCompare(String(b.id), "en", { numeric: true }));
if (cameraRows.length < 50) throw new Error("only " + cameraRows.length + " camera images; MDOT may be blocking this runner");

function point(row, kind) {
  if (!row || typeof row.latitude !== "number" || typeof row.longitude !== "number") return null;
  const name = String(row.title || kind).replace(/<[^>]+>/g, "").slice(0, 160);
  return { id: row.id, name, lat: row.latitude, lon: row.longitude, kind };
}

const eventRows = []
  .concat((incidents || []).map((row) => point(row, "incident")))
  .concat((construction || []).map((row) => point(row, /closure/i.test(row && row.title || "") ? "closure" : "work")))
  .filter(Boolean);

const fetchedAt = new Date().toISOString();
await mkdir("data", { recursive: true });
await writeFile("data/mdot-cameras.json", JSON.stringify({ fetchedAt, source: BASE + "/camera/AllForMap", cameras: cameraRows }));
await writeFile("data/mdot-incidents.json", JSON.stringify({ fetchedAt, source: BASE + "/incidents/AllForMap", events: eventRows }));
console.log("cameras", cameraRows.length, "events", eventRows.length, "detail failures", failed, "at", fetchedAt);
