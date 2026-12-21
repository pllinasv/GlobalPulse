"use client";

import { useState } from "react";
import { coast, grid, height, project, shape, width } from "../preview/geography";
import {Interventions} from "./Interventions";
import { noMeasures, advance, cost, newGame, places, type Choice, type Game } from "./world-game";
import "./world-game.css";

const decisions: { id: Choice; title: string; description: string }[] = [
  { id: "local", title: "Local reach", description: "Increase growth where the outbreak is already present." },
  { id: "routes", title: "Travel network", description: "Increase the chance of reaching linked countries." },
  { id: "quiet", title: "Low profile", description: "Slow the fictional world response each day." },
  { id: "save", title: "Save points", description: "Keep your points for a later upgrade." },
];
const byMapName = new Map<string, (typeof places)[number]>(places.map((place) => [place.map, place]));

export default function WorldGame() {
  const [origin, setOrigin] = useState("ESP");
  const [game, setGame] = useState<Game | null>(null);
  const [selected, setSelected] = useState("ESP");
  const [choice, setChoice] = useState<Choice>("routes");
  const [policy,setPolicy]=useState(noMeasures)
  const [movement,showMovement]=useState(true)
  const focus = places.find((place) => place.id === selected)!;
  const reached = game ? Object.values(game.spread).filter(Boolean).length : 0;
  const level = game?.spread[selected] ?? 0;
  const able = !game || cost(game, choice) <= game.points;

  function start() {
    setGame(newGame(origin));
    setSelected(origin);
    setChoice("routes");
  }

  function next() {
    if (!game || !able) return;
    setGame(advance(game,choice,policy))
  }

  function reset() {
    setGame(null);
    setPolicy(noMeasures);
    setSelected(origin);
    setChoice("routes");
  }

  return (
    <section className="world-game">
      <div className="world-game-head">
        <div>
          <span className="world-game-eyebrow">GLOBAL STRATEGY · TURN BASED</span>
          <h1>Outbreak: world run</h1>
          <p>Guide a fictional outbreak across 12 countries. Choose one move each day, then watch the world react.</p>
        </div>
        {game && <button className="world-reset" onClick={reset}>New game</button>}
      </div>

      <div className="world-game-stats" aria-live="polite">
        <div><span>DAY</span><strong>{game?.day ?? 0}<small> / 45</small></strong></div>
        <div><span>COUNTRIES REACHED</span><strong>{reached}<small> / {places.length}</small></strong></div>
        <div><span>EVOLUTION POINTS</span><strong>{game?.points ?? 4}</strong></div>
        <div><span>WORLD RESPONSE</span><strong>{game?.response ?? 0}<small> / 100</small></strong></div>
      </div>

      <div className="world-game-layout">
        <div className="world-map-panel">
          <div className="world-map-top"><span>WORLD MAP</span><span>{game ? `DAY ${game.day}` : "CHOOSE A START"}</span></div>
          <svg className="world-game-map" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="World map showing fictional outbreak spread by country">
            <path d={grid} className="world-map-grid" />
                <defs><marker id="outbreak-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="var(--amber)" /></marker></defs>
                {shape.map(({ name, d }) => {
              const place = byMapName.get(name);
              const value = place ? (game?.spread[place.id] ?? 0) : 0;
              return <path
                key={name}
                d={d}
                className={`world-map-country${place ? " playable" : ""}${place?.id === selected ? " selected" : ""}`}
                style={value > 0 ? { fill: `hsl(${Math.max(4, 33 - value / 5)} 76% ${Math.max(36, 67 - value / 4)}%)` } : undefined}
                onClick={place ? () => { setSelected(place.id); if (!game) setOrigin(place.id); } : undefined}
                onKeyDown={place ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelected(place.id); if (!game) setOrigin(place.id); } } : undefined}
                role={place ? "button" : undefined}
                tabIndex={place ? 0 : undefined}
                aria-label={place ? `${place.name}: ${value}% fictional spread` : undefined}
              ><title>{place ? `${place.name} · ${value}% spread` : name}</title></path>;
            })}
            <path d={coast} className="world-map-coast" />
            {game?.flows.map(flow=>{
              if(!flow.arrival&&(!movement||flow.from!==selected))return null
              const origin=places.find(p=>p.id===flow.from)!
              const target=places.find(p=>p.id===flow.to)!
              const a=project([origin.lng,origin.lat]),b=project([target.lng,target.lat])
              if(!a||!b)return null
              return <path key={game.day+flow.from+flow.to} className={flow.arrival?"world-spread-arrow":"migration-route"} d={`M${a} Q${(a[0]+b[0])/2},${(a[1]+b[1])/2-34} ${b}`} markerEnd={flow.arrival?"url(#outbreak-arrow)":undefined}><title>{origin.name} → {target.name} · {flow.travelers} travelers</title></path>
            })}
            {places.map((place) => {
              const point = project([place.lng, place.lat]);
              return point && <g key={place.id} className="world-map-marker" transform={`translate(${point[0]} ${point[1]})`} onClick={() => { setSelected(place.id); if (!game) setOrigin(place.id); }}>
                <circle r={place.id === selected ? 11 : 7} className={game?.spread[place.id] ? "reached" : ""} />
                <title>{place.name}</title>
              </g>;
            })}
          </svg>
          {game&&<div className="world-map-bottom">
          <button aria-pressed={movement} onClick={()=>showMovement(!movement)}>Migration routes</button>
          <span>{focus.name} · {game.flows.filter(f=>f.from===selected).reduce((n,f)=>n+f.travelers,0)} departures · {game.flows.filter(f=>f.to===selected).reduce((n,f)=>n+f.travelers,0)} arrivals</span>
          <span>Amber arrows show new spread this turn</span></div>}
          {game&&<Interventions game={game} selected={selected} policy={policy} change={setPolicy}/>}
          <div className="world-map-bottom"><span><i className="world-dot dormant" /> Not reached</span><span><i className="world-dot reached" /> Reached</span><span>Click a highlighted country to inspect it</span></div>
        </div>

        <aside className="world-game-side">
          <div className="world-focus">
            <span className="world-game-eyebrow">SELECTED COUNTRY</span>
            <h2>{focus.name}</h2>
            <div className="world-focus-value">{level}<small>% fictional spread</small></div>
            <div className="world-progress"><span style={{ width: `${level}%` }} /></div>
            <p>Connected to {focus.links.map((id) => places.find((p) => p.id === id)!.name).join(", ")}.</p>
          </div>

          {!game ? <div className="world-start">
            <span className="world-game-eyebrow">MISSION BRIEFING</span>
            <h2>Choose where it begins</h2>
            <p>Win by reaching all 12 countries with an average spread of 50% before the world response reaches 100. You get two points each day, plus one per newly reached country.</p>
            <label>Starting country
              <select value={origin} onChange={(event) => { setOrigin(event.target.value); setSelected(event.target.value); }}>
                {places.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
              </select>
            </label>
            <button className="world-main-action" onClick={start}>Start game →</button>
          </div> : <div className="world-decisions">
            <span className="world-game-eyebrow">{game.status === "playing" ? "CHOOSE YOUR NEXT MOVE" : "RUN COMPLETE"}</span>
            {game.status === "playing" ? <>
              <div className="world-choice-list">
                {decisions.map((decision) => {
                  const price = cost(game, decision.id);
                  const effect = decision.id === "local" ? "+3 local spread per day" : decision.id === "routes" ? "+8% arrival chance; +1 response" : decision.id === "quiet" ? "−1 response per day" : "+2 points this day";
                  return <button key={decision.id} className="world-choice" aria-pressed={choice === decision.id} disabled={price > game.points} onClick={() => setChoice(decision.id)}>
                    <span><strong>{decision.title}</strong><small>{decision.description}</small><small className="world-choice-effect">{effect}</small></span><b>{price ? `${price} pts` : "Free"}</b>
                  </button>;
                })}
              </div>
              <button className="world-main-action" disabled={!able} onClick={next}>Confirm {decisions.find((move) => move.id === choice)?.title} · Advance day {game.day + 1} →</button>
            </> : <>
              <h2>{game.status === "won" ? "You reached the world" : "The outbreak was contained"}</h2>
              <p>{game.status === "won" ? "Your choices spread the fictional signal across all game countries." : "Try a different origin or invest your points earlier."}</p>
              <button className="world-main-action" onClick={reset}>Play again →</button>
            </>}
          </div>}
        </aside>
      </div>

      <div className="world-game-footer">
        <div><span className="world-game-eyebrow">FIELD NOTES</span><ul>{(game?.log ?? ["Select a starting country and begin the run.", "Every turn is a choice. The map changes after you advance the day."]).map((entry, index) => <li key={`${index}-${entry}`}>{entry}</li>)}</ul></div>
        <p>Fictional educational game. Percentages, routes and response are invented game values. They are not real cases, forecasts, or medical guidance.</p>
      </div>
    </section>
  );
}
