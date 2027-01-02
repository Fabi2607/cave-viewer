import { describe, it, expect } from 'vitest';
import { entranceNames, surveyTitles } from '../../src/graph/nameLabels.js';

const st = (x, surveyId, flags = 0, comment = '') => ({ x, y: 0, z: 0, surveyId, flags, comment });
const surveys = [
  { id: 0, name: '', title: '', parent: 0 },
  { id: 1, name: 'area', title: 'Area', parent: 0 },
  { id: 2, name: 'big', title: 'Big Cave', parent: 1 },
  { id: 3, name: 'side', title: 'Side Passage', parent: 2 },
  { id: 4, name: 'misc', title: '', parent: 1 },
];
const stations = new Map([
  ['area.big.0', st(0, 2, 4, 'Main Entrance')],
  ['area.big.1', st(10, 2, 4)],
  ['area.big.2', st(21, 2)],
  ['area.big.side.0', st(30, 3)],
  ['area.misc.shaft.1', st(500, 4, 4)],
]);

describe('entranceNames', () => {
  const names = entranceNames(stations, surveys);
  it('prefers the comment, then the title of the survey, then the station name', () => {
    expect(names.get('area.big.0')).toEqual({ text: 'Main Entrance', named: true });
    expect(names.get('area.big.1')).toEqual({ text: 'Big Cave', named: true });
    expect(names.get('area.misc.shaft.1')).toEqual({ text: 'misc.shaft.1', named: false });
  });
  it('names entrances only', () => expect(names.size).toBe(3));
  it('works without surveys, as in .3d files', () => {
    const plain = new Map([['cave.a.1', { x: 0, y: 0, z: 0, flags: 4 }], ['cave.ab.1', { x: 1, y: 0, z: 0, flags: 0 }]]);
    expect(entranceNames(plain).get('cave.a.1')).toEqual({ text: 'a.1', named: false });
    expect(entranceNames(new Map([['7', { flags: 4 }]])).get('7').text).toBe('7');
  });
});

describe('surveyTitles', () => {
  it('lists titled surveys, largest first, at a station, without the root', () => {
    expect(surveyTitles(stations, surveys)).toEqual([
      { text: 'Big Cave', x: 10, y: 0, z: 0, count: 4 },
      { text: 'Side Passage', x: 30, y: 0, z: 0, count: 1 },
    ]);
  });
  it('keeps the title of a root that is the only one', () => {
    const one = [{ id: 1, name: 'a', title: 'Only', parent: 0 }];
    expect(surveyTitles(new Map([['a.1', st(1, 1)]]), one).map(t => t.text)).toEqual(['Only']);
  });
  it('survives a loop of parents and files without surveys', () => {
    const loop = [{ id: 1, name: 'a', title: 'A', parent: 2 }, { id: 2, name: 'b', title: 'B', parent: 1 }];
    expect(surveyTitles(new Map([['a.1', st(1, 1)]]), loop)).toHaveLength(2);
    expect(surveyTitles(stations)).toEqual([]);
  });
});
