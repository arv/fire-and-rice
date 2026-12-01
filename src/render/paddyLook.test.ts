import {describe, expect, it} from 'vitest';
import {PADDY_LOADS, SEASON_TICKS} from '../sim/defs/seasons.ts';
import * as Crop from '../sim/ids/cropStageEnum.ts';
import * as Upgrade from '../sim/ids/upgradeIdEnum.ts';
import {fieldCalendar, paddyLook} from './paddyLook.ts';

const field = (crop: 0 | 1 | 2, cropLoads = 0) => ({crop, cropLoads});

describe('how a paddy looks through the year', () => {
  it('goes from water to seedlings, green, ripe, stubble and snow', () => {
    const grown = field(Crop.growing, PADDY_LOADS);
    expect(paddyLook(field(Crop.fallow), 0).field).toBe('water');
    expect(paddyLook(grown, 0).field).toBe('seedlings');
    expect(paddyLook(grown, SEASON_TICKS).field).toBe('green');
    expect(
      paddyLook(field(Crop.ripe, PADDY_LOADS), 2 * SEASON_TICKS).field,
    ).toBe('ripe');
    expect(paddyLook(field(Crop.fallow), 2 * SEASON_TICKS).field).toBe(
      'stubble',
    );
    expect(paddyLook(field(Crop.fallow), 3 * SEASON_TICKS).field).toBe(
      'frozen',
    );
  });

  it('grows taller as summer goes on, and shows what is left standing', () => {
    const grown = field(Crop.growing, PADDY_LOADS / 2);
    const early = paddyLook(grown, SEASON_TICKS);
    const late = paddyLook(grown, 2 * SEASON_TICKS - 1);
    expect(late.grown).toBeGreaterThan(early.grown);
    expect(early.standing).toBe(0.5);
  });

  it('says which upgrades and survey the field shows', () => {
    const grown = field(Crop.growing, PADDY_LOADS);
    expect(paddyLook(grown, 0)).toEqual({
      field: 'seedlings',
      grown: 0,
      standing: 1,
    });
    expect(
      paddyLook(
        {...grown, upgrades: [Upgrade.irrigationWeir], surveyed: true},
        0,
      ),
    ).toMatchObject({weir: true, surveyed: true});
    expect(paddyLook({...grown, upgrades: [Upgrade.fertilising]}, 0).ash).toBe(
      true,
    );
  });

  it('asks for new fields with each season and as the rice grows', () => {
    expect(fieldCalendar(SEASON_TICKS)).not.toBe(
      fieldCalendar(SEASON_TICKS - 1),
    );
    expect(fieldCalendar(SEASON_TICKS + SEASON_TICKS / 4)).not.toBe(
      fieldCalendar(SEASON_TICKS),
    );
    expect(fieldCalendar(10)).toBe(fieldCalendar(11));
  });
});
