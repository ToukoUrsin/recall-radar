export const ZONE_NAME: Record<string, string> = {"airbags": "Airbags", "belts_seats": "Seats & belts", "brakes": "Brakes", "steering": "Steering", "suspension": "Suspension", "wheels_tires": "Wheels & tires", "engine": "Engine", "powertrain": "Transmission & drive", "fuel_battery": "Fuel & battery", "electrical": "Electrical", "lights": "Lights", "visibility": "Windows, mirrors & wipers", "camera": "Rear camera", "driver_assist": "Driver assist & speed control", "body": "Body, doors & latches"};

export type Zone = { c: [number, number][]; n: number; f?: number[]; p?: number; rank?: number; ex?: [string, string, string, boolean, boolean, number][] };
export type Recall = [string, string, string, string, string, number, string];
export type YearData = { zones: Record<string, Zone>; recalls: Recall[]; total: number };
export type Vehicle = { make: string; model: string; years: Record<string, YearData> };
export type Index = { m0: string; mcur: number; as_of: string; makes: [string, [string, string, string[], number][]][] };
export type WatchRow = { rank: number; make: string; model: string; year: string; zone: string; p: number; n3: number; n12: number; slug: string; last_recall: string | null; why?: [string, string, number][]; complaint_share?: number; inv?: [string, string, boolean][] };

const cache = new Map<string, Promise<any>>();
export function getJSON<T>(url: string): Promise<T> {
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }).catch((e) => { cache.delete(url); throw e; }));
  return cache.get(url)!;
}
export const getIndex = () => getJSON<Index>('/data/index.json');
export const getNumbers = () => getJSON<any>('/data/numbers.json');
export const getWatch = () => getJSON<{ as_of: string; watch: WatchRow[] }>('/data/watch.json');
export const getVehicle = (slug: string) => getJSON<Vehicle>(`/data/v/${slug}.json`);

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// month index i counts from Jan 2019
export const monthLabel = (i: number, long = false) => `${MON[((i % 12) + 12) % 12]}${long ? ' ' : " '"}${long ? 2019 + Math.floor(i / 12) : String(2019 + Math.floor(i / 12)).slice(2)}`;
export const monthOf = (iso: string) => (+iso.slice(0, 4) - 2019) * 12 + (+iso.slice(5, 7) - 1);
export const fmtDate = (iso: string) => { const d = iso.replace(/-/g, ''); return `${+d.slice(6, 8)} ${MON[+d.slice(4, 6) - 1]} ${d.slice(0, 4)}`; };
export const fmtN = (n: number) => n.toLocaleString('en-US');
export const title = (s: string) => s.replace(/\w\S*/g, (w) => (w === 'KIA' ? 'Kia' : /\d/.test(w) ? w : w.split('-').map((p) => (!p || (/^[A-Z]{1,3}$/.test(p) && !/^(TO|OF|AND|THE|ON|IN|AT|BY)$/.test(p)) ? p : p[0] + p.slice(1).toLowerCase())).join('-')));
export const campLabel = (c: string) => c.replace(/^(\d\d)([VETC])(\d{3})\d{3}$/, '$1$2-$3');

const TRUCK = /F-?150|F-?250|F-?350|F-?450|SUPER DUTY|SILVERADO|SIERRA|^RAM|\b1500\b|\b2500\b|\b3500\b|TACOMA|TUNDRA|RANGER|COLORADO|CANYON|FRONTIER|TITAN|GLADIATOR|RIDGELINE|MAVERICK|CYBERTRUCK|SANTA CRUZ|LIGHTNING|R1T|HUMMER|PICKUP|DAKOTA/;
const VAN = /ODYSSEY|SIENNA|PACIFICA|CARNIVAL|TRANSIT|SPRINTER|PROMASTER|CARAVAN|SEDONA|EXPRESS|SAVANA|QUEST|TOWN AND COUNTRY|VOYAGER|METRIS|NV200|NV ?\d|ECONOLINE|E-?SERIES|ID\.? ?BUZZ/;
const SEDAN = /CAMRY|COROLLA|CIVIC|ACCORD|ALTIMA|SENTRA|MALIBU|FUSION|FOCUS|FIESTA|ELANTRA|SONATA|OPTIMA|^K5|FORTE|JETTA|PASSAT|ARTEON|GOLF|MAZDA ?3|MAZDA ?6|^3$|^6$|IMPREZA|LEGACY|WRX|MODEL 3|MODEL S|CHARGER|CHALLENGER|^300|CRUZE|IMPALA|AVALON|MAXIMA|VERSA|PRIUS|ILX|TLX|INTEGRA|^IS|^ES|^GS|^LS|A3|A4|A6|3 SERIES|5 SERIES|C-CLASS|E-CLASS|MUSTANG|CAMARO|CORVETTE|BOLT EV|LEAF|SPARK|^FIT|INSIGHT|CLARITY|RIO|ACCENT|VELOSTER|G70|G80|G90|S60|S90|MIRAGE|DART|^200|SOUL|CT4|CT5|ATS|CTS|MKZ|CONTINENTAL|LUCID|POLESTAR 2|GT86|BRZ|86|MIATA|MX-5|SUPRA|STINGER|IONIQ$|IONIQ 6|NIRO|COOPER|BEETLE|VOLT|SONIC|ELANTRA|CR-Z/;
export function bodyFor(model: string): 'truck' | 'van' | 'sedan' | 'suv' {
  const m = model.toUpperCase();
  if (TRUCK.test(m)) return 'truck';
  if (VAN.test(m)) return 'van';
  if (SEDAN.test(m)) return 'sedan';
  return 'suv';
}
