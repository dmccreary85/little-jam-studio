import { BandStage } from './BandStage';
import { ProducerCoachBanner } from './ProducerCoachBanner';
import { SfxGagStrip } from './SfxGagStrip';
import { BassDeck } from './decks/BassDeck';
import { DrumDeck } from './decks/DrumDeck';
import { ParrotDeck } from './decks/ParrotDeck';
import { SynthDeck } from './decks/SynthDeck';
import { useStudio } from '../state/StudioContext';

export function StudioView() {
  const { selectedMember } = useStudio();

  return (
    <div className="studio-view">
      <ProducerCoachBanner />
      <BandStage />

      {selectedMember === 'dinoDrummer' && <DrumDeck />}
      {selectedMember === 'bassBear' && <BassDeck />}
      {selectedMember === 'synthUnicorn' && <SynthDeck />}
      {selectedMember === 'sillyParrot' && <ParrotDeck />}

      <SfxGagStrip />
    </div>
  );
}
