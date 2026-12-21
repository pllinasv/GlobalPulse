import test from "node:test";
import assert from "node:assert/strict";
import { forecast, advance, cost, newGame, places } from "../src/app/simulations/world-game.ts";

function play(origin, policy) {
  let game = newGame(origin);
  while (game.status === "playing") {
    let choice = policy(game);
    if (cost(game, choice) > game.points) choice = "save";
    game = advance(game, choice);
    assert.ok(game.points >= 0);
    assert.ok(game.response >= 0 && game.response <= 100);
    assert.ok(Object.values(game.spread).every((level) => level >= 0 && level <= 100));
  }
  return game;
}

test("the same origin and decisions repeat exactly", () => {
  const policy = (game) => ["routes", "local", "quiet"][game.day % 3];
  assert.deepEqual(play("ESP", policy), play("ESP", policy));
});

test("choices change the outcome and the game reaches an ending", () => {
  const balanced = play("ESP", (game) => ["routes", "local", "quiet"][game.day % 3]);
  const travelOnly = play("ESP", () => "routes");
  assert.equal(balanced.status, "won");
  assert.equal(Object.values(balanced.spread).filter(Boolean).length, places.length);
  assert.equal(travelOnly.status, "lost");
  assert.ok(travelOnly.response >= balanced.response);
  assert.ok(balanced.day < 45 && travelOnly.day < 45);
  assert.equal(advance(balanced, "save"), balanced);
});

test("a move cannot spend points that the player does not have", () => {
  const game = { ...newGame("ESP"), points: 0 };
  assert.throws(() => advance(game, "routes"), RangeError);
  assert.equal(advance(game, "save").day, 1);
});

test("closed borders block both directions and care reduces fictional growth",()=>{
 const game=newGame("ESP")
 const policy={closed:["ESP"],care:["ESP"]}
 const restricted=advance(game,"save",policy)
 assert.ok(restricted.spread.ESP<advance(game,"save").spread.ESP)
 assert.ok(restricted.flows.every(f=>f.from!=="ESP"&&f.to!=="ESP"))
 assert.deepEqual(game,newGame("ESP"))
})
test("scenario comparison does not change the live game",()=>{
 const game=newGame("ESP")
 const result=forecast(game,{closed:["ESP"],care:[]},14)
 assert.equal(result.at(-1).reached,1)
 assert.equal(game.day,0)
 assert.deepEqual(result,forecast(game,{closed:["ESP"],care:[]},14))
})
