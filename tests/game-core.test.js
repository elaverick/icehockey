import test from 'node:test';
import assert from 'node:assert/strict';
import { PERIOD_SECONDS, CLOCK_RATE, WORLD, GOAL_LINE_LEFT_X, GOAL_LINE_RIGHT_X, GOAL_HALF_WIDTH, normalize, directionIndex, formatClock, shotVelocity, isGoalLineCrossing, isIcingAttempt, resolveBoardBounce, accelerate } from '../src/game-core.js';

test('five-minute periods use the compressed clock', () => {
  assert.equal(PERIOD_SECONDS, 300);
  assert.equal(CLOCK_RATE, 4);
  assert.equal(PERIOD_SECONDS / CLOCK_RATE, 75);
});

test('clock formatting clamps and pads values', () => {
  assert.equal(formatClock(300), '5:00');
  assert.equal(formatClock(61), '1:01');
  assert.equal(formatClock(9), '0:09');
  assert.equal(formatClock(-10), '0:00');
});

test('direction vectors normalise and map to eight clockwise sprite facings', () => {
  assert.deepEqual(normalize(3, 4), { x: 0.6, y: 0.8 });
  assert.deepEqual(normalize(0, 0), { x: 0, y: 0 });
  assert.deepEqual([
    directionIndex(0, -1), directionIndex(1, -1), directionIndex(1, 0), directionIndex(1, 1),
    directionIndex(0, 1), directionIndex(-1, 1), directionIndex(-1, 0), directionIndex(-1, -1)
  ], [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(directionIndex(0, 0), 0);
});

test('shot power is clamped and the puck moves in the intended aim direction', () => {
  const shot = shotVelocity(3, 4, 9, 600);
  assert.ok(Math.abs(Math.hypot(shot.x, shot.y) - 750) < 0.001);
  assert.ok(shot.x > 0 && shot.y > 0);
  const minimum = shotVelocity(1, 0, 0, 600);
  assert.equal(minimum.x, 240);
});

test('icing requires a defensive-zone dump across the red line and goal line untouched', () => {
  const attempt = { launchX: 650, puckX: GOAL_LINE_RIGHT_X + 20, attackDirection: 1, crossedRedLine: true, touchedAfterLaunch: false };
  assert.equal(isIcingAttempt(attempt), true);
  assert.equal(isIcingAttempt({ ...attempt, touchedAfterLaunch: true }), false);
  assert.equal(isIcingAttempt({ ...attempt, crossedRedLine: false }), false);
  assert.equal(isIcingAttempt({ ...attempt, launchX: 1500 }), false);
});

test('goal lines are set inside the end boards, leaving usable space behind each net', () => {
  assert.equal(GOAL_LINE_LEFT_X, WORLD.left + 270);
  assert.equal(GOAL_LINE_RIGHT_X, WORLD.right - 270);
  assert.ok(GOAL_LINE_LEFT_X - WORLD.left > 200);
  assert.ok(WORLD.right - GOAL_LINE_RIGHT_X > 200);
});

test('a goal only counts when the puck crosses the correct goal line between the posts', () => {
  assert.equal(isGoalLineCrossing({
    oldX: GOAL_LINE_RIGHT_X - 12, newX: GOAL_LINE_RIGHT_X + 12,
    oldY: WORLD.centreY, newY: WORLD.centreY + 8, attackDirection: 1
  }), true);
  assert.equal(isGoalLineCrossing({
    oldX: GOAL_LINE_LEFT_X + 12, newX: GOAL_LINE_LEFT_X - 12,
    oldY: WORLD.centreY, newY: WORLD.centreY - 8, attackDirection: -1
  }), true);
  assert.equal(isGoalLineCrossing({
    oldX: GOAL_LINE_RIGHT_X - 12, newX: GOAL_LINE_RIGHT_X + 12,
    oldY: WORLD.centreY + GOAL_HALF_WIDTH + 20,
    newY: WORLD.centreY + GOAL_HALF_WIDTH + 20, attackDirection: 1
  }), false);
  assert.equal(isGoalLineCrossing({
    oldX: GOAL_LINE_RIGHT_X + 12, newX: GOAL_LINE_RIGHT_X - 12,
    oldY: WORLD.centreY, newY: WORLD.centreY, attackDirection: 1
  }), false);
});

test('board bounces reverse velocity with arcade restitution', () => {
  assert.deepEqual(resolveBoardBounce(-2, -100, 0, 100), { position: 0, velocity: 72 });
  assert.deepEqual(resolveBoardBounce(105, 100, 0, 100), { position: 100, velocity: -72 });
});

test('movement acceleration is responsive, capped and damped when released', () => {
  const accelerated = accelerate({ x: 0, y: 0 }, { x: 1, y: 0 }, 250, 1000, 3, 0.1);
  assert.equal(accelerated.x, 100);
  assert.equal(accelerated.y, 0);
  const capped = accelerate({ x: 240, y: 0 }, { x: 1, y: 0 }, 250, 1000, 3, 0.1);
  assert.equal(capped.x, 250);
  const drifting = accelerate({ x: 100, y: 0 }, { x: 0, y: 0 }, 250, 1000, 3, 0.1);
  assert.ok(drifting.x < 100 && drifting.x > 0);
});

test('arena world has symmetric space for crowd, glass and dasher boards', () => {
  assert.equal(WORLD.height, 1680);
  assert.equal(WORLD.top, 260);
  assert.equal(WORLD.bottom, 1420);
  assert.equal(WORLD.centreY, 840);
  assert.equal(WORLD.top, WORLD.height - WORLD.bottom);
});

import {
  FACEOFF_DURATION_SECONDS, updateFaceoffAdvantage,
  faceoffWinProbability, resolveFaceoffWinner
} from '../src/game-core.js';

test('face-offs run for three seconds', () => {
  assert.equal(FACEOFF_DURATION_SECONDS, 3);
});

test('button presses pull the face-off advantage towards the home team against steady opponent pressure', () => {
  assert.equal(updateFaceoffAdvantage(0, 1, false), -0.2);
  assert.ok(updateFaceoffAdvantage(0, 1, true) < 0);
  assert.ok(updateFaceoffAdvantage(0, 0, true) > 0);
});

test('face-off advantage stays inside the two team end-stops', () => {
  assert.equal(updateFaceoffAdvantage(0.98, 0, true), 1);
  assert.equal(updateFaceoffAdvantage(-0.98, 1, false), -1);
});

test('face-off winning probability increases monotonically with the home push', () => {
  assert.equal(faceoffWinProbability(-1), 0.06);
  assert.equal(faceoffWinProbability(0), 0.5);
  assert.equal(faceoffWinProbability(1), 0.94);
  assert.ok(faceoffWinProbability(0.6) > faceoffWinProbability(0.2));
});

test('face-off end-stops decide the winner and the timed draw uses the weighted chance', () => {
  assert.equal(resolveFaceoffWinner(1, 0.99), 0);
  assert.equal(resolveFaceoffWinner(-1, 0.01), 1);
  assert.equal(resolveFaceoffWinner(0.5, 0.7), 0);
  assert.equal(resolveFaceoffWinner(0.5, 0.8), 1);
});
