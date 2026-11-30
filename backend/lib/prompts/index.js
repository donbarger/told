import { SYSTEM_PROMPT as prodigalPrompt, NARRATION_MOOD as prodigalMood } from './prodigal.js';
import { SYSTEM_PROMPT as samaritanPrompt, NARRATION_MOOD as samaritanMood } from './samaritan.js';
import { SYSTEM_PROMPT as zacchaeusPrompt, NARRATION_MOOD as zacchaeusMood } from './zacchaeus.js';
import { SYSTEM_PROMPT as wellPrompt, NARRATION_MOOD as wellMood } from './well.js';
import { SYSTEM_PROMPT as richRulerPrompt, NARRATION_MOOD as richRulerMood } from './richRuler.js';
import { SYSTEM_PROMPT as bartimaeusPrompt, NARRATION_MOOD as bartimaeusMood } from './bartimaeus.js';
import { SYSTEM_PROMPT as talentsPrompt, NARRATION_MOOD as talentsMood } from './talents.js';
import { SYSTEM_PROMPT as debtPrompt, NARRATION_MOOD as debtMood } from './debt.js';
import { SYSTEM_PROMPT as gatePrompt, NARRATION_MOOD as gateMood } from './gate.js';
import { SYSTEM_PROMPT as widowPrompt, NARRATION_MOOD as widowMood } from './widow.js';
import { SYSTEM_PROMPT as sowerPrompt, NARRATION_MOOD as sowerMood } from './sower.js';
import { SYSTEM_PROMPT as elderPrompt, NARRATION_MOOD as elderMood } from './elder.js';
import { SYSTEM_PROMPT as phariseePrompt, NARRATION_MOOD as phariseeMood } from './pharisee.js';
import { SYSTEM_PROMPT as marthaPrompt, NARRATION_MOOD as marthaMood } from './martha.js';
import { SYSTEM_PROMPT as nicodemusPrompt, NARRATION_MOOD as nicodemusMood } from './nicodemus.js';
import { SYSTEM_PROMPT as richFoolPrompt, NARRATION_MOOD as richFoolMood } from './richFool.js';
import { SYSTEM_PROMPT as virginsPrompt, NARRATION_MOOD as virginsMood } from './virgins.js';
import { SYSTEM_PROMPT as waterPrompt, NARRATION_MOOD as waterMood } from './water.js';
import { SYSTEM_PROMPT as poolPrompt, NARRATION_MOOD as poolMood } from './pool.js';
import { SYSTEM_PROMPT as blindManPrompt, NARRATION_MOOD as blindManMood } from './blindMan.js';
import { SYSTEM_PROMPT as adulteryPrompt, NARRATION_MOOD as adulteryMood } from './adultery.js';
import { SYSTEM_PROMPT as treasurePrompt, NARRATION_MOOD as treasureMood } from './treasure.js';
import { SYSTEM_PROMPT as laborersPrompt, NARRATION_MOOD as laborersMood } from './laborers.js';
import { SYSTEM_PROMPT as legionPrompt, NARRATION_MOOD as legionMood } from './legion.js';
import { buildUserMessage }                  from './shared.js';

export const PROMPTS = {
  prodigal:   prodigalPrompt,
  samaritan:  samaritanPrompt,
  zacchaeus:  zacchaeusPrompt,
  well:       wellPrompt,
  richRuler:  richRulerPrompt,
  bartimaeus: bartimaeusPrompt,
  talents:    talentsPrompt,
  debt:       debtPrompt,
  gate:       gatePrompt,
  widow:      widowPrompt,
  sower:      sowerPrompt,
  elder:      elderPrompt,
  pharisee:   phariseePrompt,
  martha:     marthaPrompt,
  nicodemus:  nicodemusPrompt,
  richFool:   richFoolPrompt,
  virgins:    virginsPrompt,
  water:      waterPrompt,
  pool:       poolPrompt,
  blindMan:   blindManPrompt,
  adultery:   adulteryPrompt,
  treasure:   treasurePrompt,
  laborers:   laborersPrompt,
  legion:     legionPrompt,
};

// Narration delivery direction per story (see NARRATION_MOOD in each story file).
export const NARRATION_MOODS = {
  prodigal: prodigalMood,
  samaritan: samaritanMood,
  zacchaeus: zacchaeusMood,
  well: wellMood,
  richRuler: richRulerMood,
  bartimaeus: bartimaeusMood,
  talents: talentsMood,
  debt: debtMood,
  gate: gateMood,
  widow: widowMood,
  sower: sowerMood,
  elder: elderMood,
  pharisee: phariseeMood,
  martha: marthaMood,
  nicodemus: nicodemusMood,
  richFool: richFoolMood,
  virgins: virginsMood,
  water: waterMood,
  pool: poolMood,
  blindMan: blindManMood,
  adultery: adulteryMood,
  treasure: treasureMood,
  laborers: laborersMood,
  legion: legionMood,
};

export { buildUserMessage };
