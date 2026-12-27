import {
  drumPatternHitCount,
  getParrotFX,
  isDrumPatternEmpty,
  songIsEmpty,
} from './models';
import type {
  BandMember,
  BandVibe,
  ProducerActionEvent,
  ProducerEvaluationContext,
  ProducerMission,
  ProducerMissionId,
  ProducerMissionState,
  ProducerMissionStep,
} from './types';

// MARK: - Ordered Mission IDs & Catalog (All 6 Unlocked from Minute One)

export const ALL_PRODUCER_MISSION_IDS: readonly ProducerMissionId[] = [
  'buildFirstBeat',
  'lockInBassline',
  'layerMelody',
  'mixingEngineer',
  'sampleSillySound',
  'produceHitSong',
];

export const PRODUCER_MISSIONS: readonly ProducerMission[] = [
  {
    id: 'buildFirstBeat',
    number: 1,
    emoji: '🥁',
    title: 'Build Your First Beat',
    conceptBadge: 'Rhythm & Backbeat',
    producerSummary:
      'Real producers start with a steady Kick & Snare backbeat so everybody nods along!',
    accentHex: '#FB7185',
    startingMember: 'dinoDrummer',
    completionHeadline: 'You built a real rock backbeat!',
    compactCompletionHeadline: 'Real rock backbeat!',
    completionCallout: 'awesome-riff',
    steps: [
      {
        id: 'beat-kick',
        instruction: 'Tap KICK on Step 1 and Step 5!',
        compactInstruction: 'KICK on Steps 1 & 5!',
        hint: "In Dino Drummer's grid, tap the pink KICK row under numbers 1 and 5.",
      },
      {
        id: 'beat-snare',
        instruction: 'Add SNARE on Step 3 and Step 7!',
        compactInstruction: 'SNARE on Steps 3 & 7!',
        hint: 'Tap the yellow SNARE row under numbers 3 and 7 for a real backbeat!',
      },
      {
        id: 'beat-hat-play',
        instruction: 'Add 2+ HI-HAT hits & tap ▶ Play!',
        compactInstruction: '2+ HI-HATs & ▶ Play!',
        hint: 'Tap at least 2 boxes in the blue HAT row, then press the green ▶ Play button!',
      },
    ],
  },
  {
    id: 'lockInBassline',
    number: 2,
    emoji: '🐻',
    title: 'Lock In the Bassline',
    conceptBadge: 'Groove Foundation',
    producerSummary:
      'A funky bassline locks together with the drums to give your song deep, bouncy energy.',
    accentHex: '#F59E0B',
    startingMember: 'dinoDrummer',
    completionHeadline: 'Your drums & bass are locked in!',
    compactCompletionHeadline: 'Groove locked in!',
    completionCallout: 'mega-groove',
    steps: [
      {
        id: 'bass-drums',
        instruction: 'Give Dino Drummer at least 2 drum hits!',
        compactInstruction: 'Add 2+ drum hits!',
        hint: "Tap any 2 boxes in Dino Drummer's beat grid (or tap 🎲 Surprise Beat!).",
      },
      {
        id: 'bass-select',
        instruction: 'Tap 🐻 Bass Bear onstage!',
        compactInstruction: 'Tap Bass Bear onstage!',
        hint: 'Tap Bass Bear (the orange bear) up on the stage to open the bass keyboard.',
      },
      {
        id: 'bass-record',
        instruction: 'Tap Record & record 3+ bass notes!',
        compactInstruction: 'Record 3+ bass notes!',
        hint: 'Press the pink Record button, wait for 1-2-3-GO, and play 3+ bass keys!',
      },
    ],
  },
  {
    id: 'layerMelody',
    number: 3,
    emoji: '🎹',
    title: 'Layer a Melody',
    conceptBadge: 'Multi-Track Layering',
    producerSummary:
      'Producers stack drums, bass, and melodies on separate tracks so every part shines!',
    accentHex: '#C084FC',
    startingMember: 'synthUnicorn',
    completionHeadline: 'All 3 musical layers are stacking!',
    compactCompletionHeadline: '3 layers stacked!',
    completionCallout: 'awesome-riff',
    steps: [
      {
        id: 'melody-foundation',
        instruction: 'Have both Drums and Bass active!',
        compactInstruction: 'Need Drums + Bass active!',
        hint: 'Make sure Dino Drummer has a beat AND Bass Bear has notes (or pick a Starter in 🎵 Songs!).',
      },
      {
        id: 'melody-select',
        instruction: 'Tap 🦄 Synth Unicorn onstage!',
        compactInstruction: 'Tap Synth Unicorn!',
        hint: 'Tap Synth Unicorn onstage — try picking a cool voice or Magic Chords!',
      },
      {
        id: 'melody-record',
        instruction: 'Tap Record & record 3+ synth notes!',
        compactInstruction: 'Record 3+ synth notes!',
        hint: 'Hit Record and play 3+ piano keys or Magic Chords on top of your groove!',
      },
    ],
  },
  {
    id: 'mixingEngineer',
    number: 4,
    emoji: '🎚️',
    title: 'Be the Mixing Engineer',
    conceptBadge: 'Mute Drop & Tempo',
    producerSummary:
      'Drop an instrument out for a breakdown, bring it back for the drop, and dial the tempo!',
    accentHex: '#38BDF8',
    startingMember: 'dinoDrummer',
    completionHeadline: 'Pro mixing breakdown & tempo shift!',
    compactCompletionHeadline: 'Pro mix breakdown!',
    completionCallout: 'mega-groove',
    steps: [
      {
        id: 'mix-play',
        instruction: 'Press ▶ Play with at least 1 track active!',
        compactInstruction: '▶ Play with 1+ track!',
        hint: 'Make sure at least one bandmate has music (or pick a Starter in 🎵 Songs), then tap ▶ Play!',
      },
      {
        id: 'mix-mute',
        instruction: 'Mute any bandmate for a breakdown!',
        compactInstruction: 'Mute a bandmate!',
        hint: 'Tap the speaker Mute button on any bandmate onstage or in the deck header.',
      },
      {
        id: 'mix-unmute',
        instruction: 'Unmute them back in for the drop!',
        compactInstruction: 'Unmute for the drop!',
        hint: 'Tap that red Muted speaker button again so they jump right back into the groove!',
      },
      {
        id: 'mix-bpm',
        instruction: 'Tap BPM + or - to change the tempo!',
        compactInstruction: 'Change BPM (+ or -)!',
        hint: 'Use the - or + buttons next to BPM in the top bar to hear how speed changes the mood!',
      },
    ],
  },
  {
    id: 'sampleSillySound',
    number: 5,
    emoji: '🎙️',
    title: 'Sample a Silly Sound',
    conceptBadge: 'Sound Design & Pitch',
    producerSummary:
      'Turn any funny real-world noise into a musical instrument pitched high and low!',
    accentHex: '#F43F5E',
    startingMember: 'synthUnicorn',
    completionHeadline: 'You invented a brand-new instrument!',
    compactCompletionHeadline: 'New instrument invented!',
    completionCallout: 'awesome-riff',
    steps: [
      {
        id: 'sample-choose',
        instruction: 'On Synth Unicorn, tap 🎙️ My Sound!',
        compactInstruction: 'Pick 🎙️ My Sound!',
        hint: 'Select Synth Unicorn onstage, then tap the 🎙️ My Sound pill in the voice bar.',
      },
      {
        id: 'sample-record',
        instruction: 'Tap Record My Sound & make a funny noise!',
        compactInstruction: 'Record My Sound!',
        hint: 'Tap the Record My Sound button and make a silly noise, meow, or roar!',
      },
      {
        id: 'sample-play3',
        instruction: 'Play 3 different notes with My Sound!',
        compactInstruction: 'Play 3 notes with My Sound!',
        hint: 'Tap 3 different keys (low & high!) on the keyboard to hear your sound change pitch!',
      },
    ],
  },
  {
    id: 'produceHitSong',
    number: 6,
    emoji: '🦜',
    title: 'Produce a Hit Song',
    conceptBadge: 'Arrangement & Bounce',
    producerSummary:
      'Arrange all four bandmates, compare two studio mixes, and save your finished hit!',
    accentHex: '#34D399',
    startingMember: 'sillyParrot',
    completionHeadline: 'Hit song arranged, mixed & saved!',
    compactCompletionHeadline: 'Hit song saved!',
    completionCallout: 'mega-groove',
    steps: [
      {
        id: 'hit-arrange',
        instruction: 'Full band + Parrot voice or Parrot FX!',
        compactInstruction: 'Full band + Parrot!',
        hint: 'Have Drums, Bass & Synth (or load a Starter in 🎵 Songs) plus a Silly Parrot recording or funny Parrot FX!',
      },
      {
        id: 'hit-vibe',
        instruction: 'Flip between 🎭 Showtime & 🌿 Cozy!',
        compactInstruction: 'Flip 🎭 Showtime & 🌿 Cozy!',
        hint: 'Tap the 🎭 / 🌿 vibe switch in the top bar to compare two studio mixes!',
      },
      {
        id: 'hit-save',
        instruction: 'Tap 💾 Save to keep your hit song!',
        compactInstruction: 'Tap 💾 Save your hit!',
        hint: 'Tap 💾 Save in the top bar and save your finished song to the library!',
      },
    ],
  },
];

export function getProducerMission(id: ProducerMissionId): ProducerMission {
  return PRODUCER_MISSIONS.find((m) => m.id === id) ?? PRODUCER_MISSIONS[0];
}

export function getNextProducerMissionId(
  id: ProducerMissionId
): ProducerMissionId | null {
  const idx = ALL_PRODUCER_MISSION_IDS.indexOf(id);
  if (idx < 0 || idx + 1 >= ALL_PRODUCER_MISSION_IDS.length) return null;
  return ALL_PRODUCER_MISSION_IDS[idx + 1];
}

// MARK: - Pure State Engine

const STORAGE_KEY = 'little-jam-studio.producerMissions.completed';

export function createInitialProducerState(
  completedMissionIds: ProducerMissionId[] = []
): ProducerMissionState {
  return {
    activeMissionId: null,
    currentStepIndex: 0,
    completedStepCount: 0,
    isMissionComplete: false,
    completedMissionIds: Array.from(new Set(completedMissionIds)),
    confettiBurstCount: 0,
    distinctSampledNotesPlayed: [],
    hasSelectedBassBear: false,
    hasSelectedSynthUnicorn: false,
    hasPlayedWithInstrument: false,
    hasMutedBreakdown: false,
    hasUnmutedDrop: false,
    hasChangedBpm: false,
    hasChangedParrotFX: false,
    vibesSeenInMission: [],
    hasSavedSongInMission: false,
  };
}

function resetTransientFlags(
  state: ProducerMissionState
): ProducerMissionState {
  return {
    ...state,
    distinctSampledNotesPlayed: [],
    hasSelectedBassBear: false,
    hasSelectedSynthUnicorn: false,
    hasPlayedWithInstrument: false,
    hasMutedBreakdown: false,
    hasUnmutedDrop: false,
    hasChangedBpm: false,
    hasChangedParrotFX: false,
    vibesSeenInMission: [],
    hasSavedSongInMission: false,
  };
}

function addUnique<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? [...list] : [...list, value];
}

export interface StartMissionResult {
  state: ProducerMissionState;
  recommendedMember: BandMember;
  shouldResetToBlank: boolean;
  justCompletedMission: ProducerMission | null;
}

/**
 * Starts a Producer Mission and computes recommended studio setup (matching Swift's `startMission`).
 */
export function startProducerMission(
  prevState: ProducerMissionState,
  missionId: ProducerMissionId,
  ctx: ProducerEvaluationContext
): StartMissionResult {
  let state: ProducerMissionState = {
    ...resetTransientFlags(prevState),
    activeMissionId: missionId,
    currentStepIndex: 0,
    completedStepCount: 0,
    isMissionComplete: false,
  };

  let recommendedMember: BandMember = ctx.selectedMember;
  let shouldResetToBlank = false;

  switch (missionId) {
    case 'buildFirstBeat': {
      const d = ctx.project.drumPattern;
      const alreadyHasBackbeat =
        Boolean(d.kick[0]) &&
        Boolean(d.kick[4]) &&
        Boolean(d.snare[2]) &&
        Boolean(d.snare[6]);
      if (alreadyHasBackbeat) {
        shouldResetToBlank = true;
      }
      recommendedMember = 'dinoDrummer';
      break;
    }
    case 'lockInBassline': {
      if (drumPatternHitCount(ctx.project.drumPattern) < 2) {
        recommendedMember = 'dinoDrummer';
      } else if (
        ctx.selectedMember !== 'dinoDrummer' &&
        ctx.selectedMember !== 'bassBear'
      ) {
        recommendedMember = 'dinoDrummer';
      }
      break;
    }
    case 'layerMelody': {
      if (isDrumPatternEmpty(ctx.project.drumPattern)) {
        recommendedMember = 'dinoDrummer';
      } else if (ctx.project.bassNotes.length === 0) {
        recommendedMember = 'bassBear';
      }
      break;
    }
    case 'mixingEngineer': {
      if (songIsEmpty(ctx.project)) {
        recommendedMember = 'dinoDrummer';
      }
      break;
    }
    case 'sampleSillySound': {
      recommendedMember = 'synthUnicorn';
      break;
    }
    case 'produceHitSong': {
      state = {
        ...state,
        vibesSeenInMission: [ctx.project.vibe],
      };
      const hasTrio =
        !isDrumPatternEmpty(ctx.project.drumPattern) &&
        ctx.project.bassNotes.length > 0 &&
        ctx.project.synthNotes.length > 0;
      recommendedMember = hasTrio ? 'sillyParrot' : 'dinoDrummer';
      break;
    }
  }

  const evalCtx: ProducerEvaluationContext = shouldResetToBlank
    ? {
        ...ctx,
        selectedMember: recommendedMember,
        isPlaying: false,
      }
    : {
        ...ctx,
        selectedMember: recommendedMember,
      };

  const evaluated = shouldResetToBlank
    ? { state, justCompletedMission: null }
    : evaluateProducerMission(state, evalCtx);

  return {
    state: evaluated.state,
    recommendedMember,
    shouldResetToBlank,
    justCompletedMission: evaluated.justCompletedMission,
  };
}

export function dismissProducerMission(
  state: ProducerMissionState
): ProducerMissionState {
  return {
    ...resetTransientFlags(state),
    activeMissionId: null,
    currentStepIndex: 0,
    completedStepCount: 0,
    isMissionComplete: false,
  };
}

function isMission6Step1Done(
  state: ProducerMissionState,
  ctx: ProducerEvaluationContext
): boolean {
  const { project } = ctx;
  const hasTrio =
    !isDrumPatternEmpty(project.drumPattern) &&
    project.bassNotes.length > 0 &&
    project.synthNotes.length > 0;
  if (!hasTrio) return false;
  return (
    project.parrotClips.length > 0 ||
    state.hasChangedParrotFX ||
    getParrotFX(project) !== 'normal'
  );
}

export interface ProducerEvaluationResult {
  state: ProducerMissionState;
  justCompletedMission: ProducerMission | null;
}

/**
 * Purely evaluates the active mission's step progression against current Studio state.
 */
export function evaluateProducerMission(
  prevState: ProducerMissionState,
  ctx: ProducerEvaluationContext
): ProducerEvaluationResult {
  const missionId = prevState.activeMissionId;
  if (!missionId || prevState.isMissionComplete) {
    return { state: prevState, justCompletedMission: null };
  }

  const mission = getProducerMission(missionId);
  let state = { ...prevState };
  let stepFlags: boolean[];

  switch (missionId) {
    case 'buildFirstBeat': {
      const d = ctx.project.drumPattern;
      const step1 = Boolean(d.kick[0]) && Boolean(d.kick[4]);
      const step2 = step1 && Boolean(d.snare[2]) && Boolean(d.snare[6]);
      const hiHatCount = d.hihat.filter(Boolean).length;
      const step3 = step2 && hiHatCount >= 2 && ctx.isPlaying;
      stepFlags = [step1, step2, step3];
      break;
    }

    case 'lockInBassline': {
      const step1 = drumPatternHitCount(ctx.project.drumPattern) >= 2;
      if (step1 && ctx.selectedMember === 'bassBear') {
        state.hasSelectedBassBear = true;
      }
      const step2 =
        step1 &&
        (ctx.selectedMember === 'bassBear' || state.hasSelectedBassBear);
      const step3 = step2 && ctx.project.bassNotes.length >= 3;
      stepFlags = [step1, step2, step3];
      break;
    }

    case 'layerMelody': {
      const step1 =
        drumPatternHitCount(ctx.project.drumPattern) > 0 &&
        ctx.project.bassNotes.length > 0;
      if (step1 && ctx.selectedMember === 'synthUnicorn') {
        state.hasSelectedSynthUnicorn = true;
      }
      const step2 =
        step1 &&
        (ctx.selectedMember === 'synthUnicorn' || state.hasSelectedSynthUnicorn);
      const step3 = step2 && ctx.project.synthNotes.length >= 3;
      stepFlags = [step1, step2, step3];
      break;
    }

    case 'mixingEngineer': {
      if (ctx.isPlaying && !songIsEmpty(ctx.project)) {
        state.hasPlayedWithInstrument = true;
      }
      const step1 = state.hasPlayedWithInstrument;
      if (step1 && ctx.project.mutedMembers.length > 0) {
        state.hasMutedBreakdown = true;
      }
      const step2 = step1 && state.hasMutedBreakdown;
      if (step2 && ctx.project.mutedMembers.length === 0) {
        state.hasUnmutedDrop = true;
      }
      const step3 = step2 && state.hasUnmutedDrop;
      const step4 = step3 && state.hasChangedBpm;
      stepFlags = [step1, step2, step3, step4];
      break;
    }

    case 'sampleSillySound': {
      const step1 =
        ctx.selectedMember === 'synthUnicorn' &&
        ctx.project.synthVoice === 'customSampler';
      const step2 = step1 && ctx.project.customSample !== null;
      const step3 = step2 && state.distinctSampledNotesPlayed.length >= 3;
      stepFlags = [step1, step2, step3];
      break;
    }

    case 'produceHitSong': {
      state.vibesSeenInMission = addUnique(
        state.vibesSeenInMission,
        ctx.project.vibe
      );
      const step1 = isMission6Step1Done(state, ctx);
      const step2 = step1 && state.vibesSeenInMission.length >= 2;
      const step3 = step2 && state.hasSavedSongInMission;
      stepFlags = [step1, step2, step3];
      break;
    }
  }

  let doneCount = 0;
  for (const flag of stepFlags) {
    if (flag) {
      doneCount += 1;
    } else {
      break;
    }
  }

  state.completedStepCount = doneCount;

  if (doneCount >= mission.steps.length) {
    state.currentStepIndex = Math.max(0, mission.steps.length - 1);
    state.isMissionComplete = true;
    state.completedMissionIds = addUnique(state.completedMissionIds, mission.id);
    state.confettiBurstCount += 1;
    return { state, justCompletedMission: mission };
  }

  state.currentStepIndex = doneCount;
  return { state, justCompletedMission: null };
}

/**
 * Processes a live Studio action event and immediately re-evaluates the active mission.
 */
export function handleProducerEvent(
  prevState: ProducerMissionState,
  event: ProducerActionEvent,
  ctx: ProducerEvaluationContext
): ProducerEvaluationResult {
  const missionId = prevState.activeMissionId;
  if (!missionId || prevState.isMissionComplete) {
    return { state: prevState, justCompletedMission: null };
  }

  let state: ProducerMissionState = { ...prevState };

  switch (event.type) {
    case 'notePlayed': {
      if (
        missionId === 'sampleSillySound' &&
        event.member === 'synthUnicorn' &&
        event.synthVoice === 'customSampler' &&
        event.hasCustomSample
      ) {
        state.distinctSampledNotesPlayed = addUnique(
          state.distinctSampledNotesPlayed,
          Math.round(event.midiNote)
        );
      }
      break;
    }

    case 'muteToggled': {
      if (missionId === 'mixingEngineer') {
        if (ctx.isPlaying && !songIsEmpty(ctx.project)) {
          state.hasPlayedWithInstrument = true;
        }
        if (state.hasPlayedWithInstrument) {
          if (event.isNowMuted) {
            state.hasMutedBreakdown = true;
          } else if (state.hasMutedBreakdown) {
            state.hasUnmutedDrop = true;
          }
        }
      }
      break;
    }

    case 'bpmChanged': {
      if (
        missionId === 'mixingEngineer' &&
        Math.abs(event.from - event.to) > 0.01 &&
        state.hasUnmutedDrop
      ) {
        state.hasChangedBpm = true;
      }
      break;
    }

    case 'vibeSwitched': {
      if (missionId === 'produceHitSong' && event.from !== event.to) {
        let vibes: BandVibe[] = addUnique(state.vibesSeenInMission, event.from);
        vibes = addUnique(vibes, event.to);
        state.vibesSeenInMission = vibes;
      }
      break;
    }

    case 'parrotFxChanged': {
      if (missionId === 'produceHitSong') {
        state.hasChangedParrotFX = true;
      }
      break;
    }

    case 'starterLoaded': {
      if (missionId === 'produceHitSong') {
        state.vibesSeenInMission = addUnique(
          state.vibesSeenInMission,
          ctx.project.vibe
        );
      }
      break;
    }

    case 'songSaved': {
      if (missionId === 'produceHitSong') {
        const step1Done = isMission6Step1Done(state, ctx);
        const step2Done = state.vibesSeenInMission.length >= 2;
        if (step1Done && step2Done) {
          state.hasSavedSongInMission = true;
        }
      }
      break;
    }

    case 'stateChanged':
      break;
  }

  return evaluateProducerMission(state, ctx);
}

export function getCurrentProducerStep(
  state: ProducerMissionState
): ProducerMissionStep | null {
  if (!state.activeMissionId || state.isMissionComplete) return null;
  const mission = getProducerMission(state.activeMissionId);
  const safeIndex = Math.min(
    Math.max(state.currentStepIndex, 0),
    Math.max(0, mission.steps.length - 1)
  );
  return mission.steps[safeIndex] ?? null;
}

export function getProducerPromptText(
  state: ProducerMissionState,
  compact = false
): string {
  if (!state.activeMissionId) return '';
  const mission = getProducerMission(state.activeMissionId);

  if (state.isMissionComplete) {
    const headline = compact
      ? mission.compactCompletionHeadline
      : mission.completionHeadline;
    return compact
      ? `🎉 COMPLETE! ${headline}`
      : `🎉 MISSION COMPLETE! ${headline}`;
  }

  const step = getCurrentProducerStep(state);
  if (!step) return '';

  const stepNum = state.currentStepIndex + 1;
  const total = mission.steps.length;
  let base = compact ? step.compactInstruction : step.instruction;

  if (mission.id === 'sampleSillySound' && state.currentStepIndex === 2) {
    const count = Math.min(state.distinctSampledNotesPlayed.length, 3);
    base += ` (${count}/3)`;
  }

  return compact
    ? `${stepNum}/${total}: ${base}`
    : `Step ${stepNum}/${total}: ${base}`;
}

// MARK: - LocalStorage Persistence Helper (Safe for SSR/jsdom/private mode)

export function loadCompletedMissionIds(): ProducerMissionId[] {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validSet = new Set<string>(ALL_PRODUCER_MISSION_IDS);
    return parsed.filter(
      (item): item is ProducerMissionId =>
        typeof item === 'string' && validSet.has(item)
    );
  } catch {
    return [];
  }
}

export function saveCompletedMissionIds(
  ids: readonly ProducerMissionId[]
): void {
  try {
    const ordered = ALL_PRODUCER_MISSION_IDS.filter((id) => ids.includes(id));
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(ordered));
  } catch {
    // Ignore storage quota / private-browsing errors gracefully.
  }
}
