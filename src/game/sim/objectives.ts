/**
 * Progressive objectives: a light campaign spine that teaches the game and
 * rewards growth. All are checked in parallel; the UI surfaces the next few.
 */

export interface ObjectiveDef {
  id: string;
  title: string;
  desc: string;
  reward: number;
}

export const OBJECTIVES: ObjectiveDef[] = [
  {
    id: 'firstBus',
    title: 'Open your first bus route',
    desc: 'Pick the Bus route tool, click stops along streets, then Build.',
    reward: 25_000_000,
  },
  {
    id: 'pax2k',
    title: 'Carry 2,000 passengers in a day',
    desc: 'Serve busy areas — try the demand heatmap overlay.',
    reward: 25_000_000,
  },
  {
    id: 'fiveRoutes',
    title: 'Operate 5 routes of your own',
    desc: 'Buses, trams or river boats — the inherited Tube does not count.',
    reward: 50_000_000,
  },
  {
    id: 'riverBoat',
    title: 'Run a river bus',
    desc: 'Use the River bus tool and connect at least two Thames piers.',
    reward: 30_000_000,
  },
  {
    id: 'pax15k',
    title: 'Reach 15,000 daily boardings',
    desc: 'Dense frequencies win riders — add vehicles to shorten headways.',
    reward: 75_000_000,
  },
  {
    id: 'happy75',
    title: 'Reach 75% passenger happiness',
    desc: 'Short waits and uncrowded vehicles beat expectations.',
    reward: 50_000_000,
  },
  {
    id: 'newTube',
    title: 'Open a new Underground line',
    desc: 'Tunnelling is costly — a loan can bridge the construction bill.',
    reward: 200_000_000,
  },
  {
    id: 'pax30k',
    title: 'Reach 30,000 daily boardings',
    desc: 'A true network: every Londoner within a short walk of a service.',
    reward: 150_000_000,
  },
];

export interface ObjectiveCtx {
  customRouteCount: number;
  boardingsToday: number;
  hasBoat: boolean;
  hasCustomTube: boolean;
  happiness: number;
}

/** Returns ids newly completed given current state. */
export function checkObjectives(ctx: ObjectiveCtx, done: Set<string>): ObjectiveDef[] {
  const fresh: ObjectiveDef[] = [];
  const win = (id: string, cond: boolean) => {
    if (cond && !done.has(id)) {
      done.add(id);
      fresh.push(OBJECTIVES.find((o) => o.id === id)!);
    }
  };
  win('firstBus', ctx.customRouteCount > 0);
  win('pax2k', ctx.boardingsToday >= 2000);
  win('fiveRoutes', ctx.customRouteCount >= 5);
  win('riverBoat', ctx.hasBoat);
  win('pax15k', ctx.boardingsToday >= 15_000);
  win('happy75', ctx.happiness >= 75);
  win('newTube', ctx.hasCustomTube);
  win('pax30k', ctx.boardingsToday >= 30_000);
  return fresh;
}
