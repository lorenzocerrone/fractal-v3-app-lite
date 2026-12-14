// What the button of the agent says, in a few words (steps A1 and A6): what the agent
// does now (it waits for the choice of the person, a run of its own goes on), else
// "hands off" while the person has it on, else its last action and when. A run that
// goes on when the person sets "Hands off" is not stopped: the button says the run.
// A pure function, with tests for `node --test`.
import { HANDS_OFF } from '../words.js';

/**
 * { state, text }: `state` is 'waiting' or 'running' (`now.kind`), 'hands-off', or
 * 'done'. `now`: what the agent does now (`nowOf`), or null; `last`: the newest line
 * of the list, or null; `handsOff`: whether it is on; `when(time)`: the words of a
 * time.
 */
export function doingOf({ now = null, last = null, handsOff = false, when = () => '' } = {}) {
	if (now) return { state: now.kind, text: now.text };
	if (handsOff) return { state: 'hands-off', text: HANDS_OFF.button };
	if (last) return { state: 'done', text: [last.text, when(last.time)].filter(Boolean).join(' · ') };
	return { state: 'done', text: '' };
}
