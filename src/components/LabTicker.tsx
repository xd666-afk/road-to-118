import { useEffect, useState } from 'react';
import { AudioLines } from 'lucide-react';
import { AUTO_PULSE_LINE, PARALLEL_REACTORS_LINE, labTickerEra } from '../data/labTicker';
import './lab-ticker.css';

export interface TickerEvent { text: string; at: number; }

export default function LabTicker({ discovered, automatic, running, reduced, event }: {
  discovered: number; automatic: boolean; running: number; reduced: boolean; event?: TickerEvent;
}) {
  const era = labTickerEra(discovered);
  const parallel = running >= 3;
  const [{ current, previous }, setFrame] = useState<{ current: string; previous?: string }>({ current: era.lines[0] });

  useEffect(() => {
    let timer: number;
    const lines: string[] = [...era.lines];
    if (automatic) lines.push(AUTO_PULSE_LINE);
    if (parallel) lines.push(PARALLEL_REACTORS_LINE);
    let index = 0;
    function show(text: string) {
      setFrame(frame => frame.current === text ? frame : { current: text, previous: frame.current });
    }
    function rotate() {
      show(lines[index++ % lines.length]);
      timer = window.setTimeout(rotate, 18000 + Math.random() * 6000);
    }
    const remaining = event ? event.at + 22000 - Date.now() : 0;
    if (event && remaining > 0) {
      show(event.text);
      timer = window.setTimeout(rotate, remaining);
    } else {
      if (automatic || parallel) index = era.lines.length + Number(automatic && parallel);
      rotate();
    }
    return () => window.clearTimeout(timer);
  }, [era, automatic, parallel, event]);

  return <aside className="lab-ticker" aria-label="实验室短讯" data-reduced={reduced}>
    <AudioLines size={13} aria-hidden="true"/>
    <span className="lab-ticker__lines">
      {!reduced && previous && <span className="lab-ticker__out" key={`out-${current}`} aria-hidden="true">{previous}</span>}
      <span className="lab-ticker__in" key={current}>{current}</span>
    </span>
  </aside>;
}
