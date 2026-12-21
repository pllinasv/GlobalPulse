export const places = [
  { id: "USA", name: "United States", map: "United States of America", lat: 39, lng: -98, links: ["BRA", "GBR", "RUS", "JPN"] },
  { id: "BRA", name: "Brazil", map: "Brazil", lat: -12, lng: -52, links: ["USA", "ESP", "NGA", "ZAF"] },
  { id: "GBR", name: "United Kingdom", map: "United Kingdom", lat: 54, lng: -2, links: ["USA", "ESP", "NGA", "RUS"] },
  { id: "ESP", name: "Spain", map: "Spain", lat: 40, lng: -4, links: ["BRA", "GBR", "EGY"] },
  { id: "NGA", name: "Nigeria", map: "Nigeria", lat: 9, lng: 8, links: ["BRA", "GBR", "ZAF", "EGY", "IND"] },
  { id: "ZAF", name: "South Africa", map: "South Africa", lat: -29, lng: 25, links: ["BRA", "NGA", "IND", "AUS"] },
  { id: "EGY", name: "Egypt", map: "Egypt", lat: 27, lng: 30, links: ["ESP", "NGA", "IND"] },
  { id: "IND", name: "India", map: "India", lat: 22, lng: 79, links: ["NGA", "ZAF", "EGY", "CHN", "AUS"] },
  { id: "CHN", name: "China", map: "China", lat: 35, lng: 104, links: ["IND", "RUS", "JPN", "AUS"] },
  { id: "RUS", name: "Russia", map: "Russia", lat: 61, lng: 90, links: ["USA", "GBR", "CHN", "JPN"] },
  { id: "JPN", name: "Japan", map: "Japan", lat: 36, lng: 138, links: ["USA", "CHN", "RUS", "AUS"] },
  { id: "AUS", name: "Australia", map: "Australia", lat: -25, lng: 134, links: ["ZAF", "IND", "CHN", "JPN"] },
] as const;

export type Choice = "local" | "routes" | "quiet" | "save";
export type Policy={closed:string[];care:string[]}
export type Flow={from:string;to:string;travelers:number;arrival:boolean}
export const noMeasures:Policy={closed:[],care:[]}
export type Game = {
  flows: Flow[];
  day: number;
  origin: string;
  spread: Record<string, number>;
  points: number;
  local: number;
  routes: number;
  quiet: number;
  response: number;
  status: "playing" | "won" | "lost";
  log: string[];
};

const labels: Record<Choice, string> = {
  local: "Local reach",
  routes: "Travel network",
  quiet: "Low profile",
  save: "Save points",
};

export function cost(game: Game, choice: Choice) {
  return choice === "save" ? 0 : 3 + game[choice];
}

export function newGame(origin: string): Game {
  const place = places.find((p) => p.id === origin);
  if (!place) throw new RangeError("Unknown starting country");
  return {
    flows:[],
    day: 0,
    origin,
    spread: Object.fromEntries(places.map((p) => [p.id, p.id === origin ? 12 : 0])),
    points: 4,
    local: 0,
    routes: 0,
    quiet: 0,
    response: 0,
    status: "playing",
    log: [`Day 0 · The fictional outbreak begins in ${place.name}.`],
  };
}

function roll(day: number, from: number, to: number) {
  const value = Math.sin(day * 91.7 + from * 37.31 + to * 17.53) * 43758.5453;
  return value - Math.floor(value);
}

export function advance(game: Game, choice: Choice, policy:Policy=noMeasures): Game {
  if (game.status !== "playing") return game;
  const price = cost(game, choice);
  if (price > game.points) throw new RangeError("Not enough points for that choice");
  const day = game.day + 1;
  const upgrades = {
    local: game.local + Number(choice === "local"),
    routes: game.routes + Number(choice === "routes"),
    quiet: game.quiet + Number(choice === "quiet"),
  };
  const spread = { ...game.spread };
  const flows:Flow[]=[];
  const arrivals = new Set<string>();
  for (const [index, place] of places.entries()) {
    const level = game.spread[place.id];
    if(level){
      const gain=4+upgrades.local*3+Math.floor(level/20)+Math.floor(roll(day,index,index)*4)
      spread[place.id]=Math.min(100,level+(policy.care.includes(place.id)?Math.ceil(gain/2):gain))
    }
    if(policy.closed.includes(place.id))continue
    for(const destination of place.links){
      if(policy.closed.includes(destination))continue
      const target=places.findIndex(p=>p.id===destination)
      const travelers=10+Math.floor(roll(day+90,index,target)*90)
      const chance=Math.min(0.8,0.04+level/280+upgrades.routes*0.08-game.response/500)
      const arrival=level>=30&&!game.spread[destination]&&!arrivals.has(destination)&&roll(day,index,target)<chance
      flows.push({from:place.id,to:destination,travelers,arrival})
      if(arrival)arrivals.add(destination)
    }
  }
  for (const destination of arrivals) spread[destination] = 5;
  const total = Object.values(spread).reduce((sum, level) => sum + level, 0);
  const response = Math.min(100, game.response + Math.max(1, 1 + Math.ceil(total / 180) + arrivals.size + upgrades.routes - upgrades.quiet));
  const reached = Object.values(spread).filter(Boolean).length;
  const average = total / places.length;
  const status = response >= 100 || day >= 45 ? "lost" : reached === places.length && average >= 50 ? "won" : "playing";
  const entries = [
    `Day ${day} · ${choice === "save" ? "Saved points" : labels[choice] + " upgraded"}; spent ${price} point${price === 1 ? "" : "s"}.`,
    ...[...arrivals].map((id) => `Day ${day} · The outbreak reached ${places.find((p) => p.id === id)!.name}.`),
    ...(status === "won" ? [`Day ${day} · Your signal reached the world. Simulation complete.`] : []),
    ...(status === "lost" ? [`Day ${day} · The world response contained the outbreak. Simulation complete.`] : []),
  ];
  return {
    ...game,
    ...upgrades,
    flows,
    day,
    spread,
    points: game.points - price + 2 + arrivals.size,
    response,
    status,
    log: [...entries.reverse(), ...game.log].slice(0, 7),
  };
}

export function forecast(game:Game, policy:Policy, days:number){
 let state=game
 const points=[]
 for(let i=0;i<days&&state.status==="playing";i++){
   state=advance(state,"save",policy)
   const values=Object.values(state.spread)
   points.push({day:state.day,reached:values.filter(Boolean).length,average:Math.round(values.reduce((a,b)=>a+b,0)/values.length),travelers:state.flows.reduce((n,f)=>n+f.travelers,0)})
 }
 return points
}
