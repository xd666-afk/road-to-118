import { useState, type CSSProperties } from 'react';
import { Check } from 'lucide-react';
import { NEON_CALIBRATION_REWARD, NEON_REFERENCE_LINES } from '../game/projects';
import Modal from './Modal';
import './neon-spectrum.css';

const TITLE = '氖的首次光谱实验';
const SOURCE = 'https://physics.nist.gov/PhysRefData/Handbook/Tables/neontable2.htm';
const CANDIDATES = [573.4, ...NEON_REFERENCE_LINES, 628.5, 659.4].sort((left, right) => left - right);
const COLORS = ['#eee681', '#ffda69', '#ff9b5a', '#ff8658', '#ff6555', '#ff554b'];

export default function NeonSpectrum({ onClose, onConfirm }: {
  onClose: () => void;
  onConfirm: (lines: readonly number[]) => boolean;
}) {
  const [focus, setFocus] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);
  const [complete, setComplete] = useState(false);
  const resolved = focus >= 70;

  function toggleLine(line: number) {
    setSelected(previous => previous.includes(line) ? previous.filter(item => item !== line) : [...previous, line]);
    setChecked(false);
  }

  function confirm() {
    if (onConfirm(selected)) setComplete(true);
    else setChecked(true);
  }

  return <Modal title={TITLE} onClose={onClose}>
    <div className="neon-experiment">
      {complete ? <>
        <p className="neon-result" role="status"><Check size={18} aria-hidden="true"/>氖谱线已确认 · +{NEON_CALIBRATION_REWARD} 科研点</p>
        <p>受到激发的氖原子会发出特定波长的光。把这些亮线的位置与参考光谱比对，就能辨认样本里的元素。</p>
        <a href={SOURCE} target="_blank" rel="noreferrer">查看 NIST 氖谱线数据 ↗</a>
        <button type="button" className="primary-button full" onClick={onClose}>返回观测站</button>
      </> : <>
        <p>把探测器调清晰，再从观测光谱里挑出和参考谱吻合的三条亮线。</p>
        <label className="neon-focus">
          <span>探测器焦距 <strong>{focus}%</strong></span>
          <input aria-label="探测器焦距" type="range" min={0} max={100} step={5} value={focus}
            onChange={event => setFocus(Number(event.target.value))}/>
        </label>
        <div className="neon-spectrum" aria-hidden="true" style={{ '--line-blur': `${(100 - focus) / 14}px` } as CSSProperties}>
          {CANDIDATES.map((line, index) => <span key={line} className="neon-line" data-selected={selected.includes(line)}
            style={{ left: `${(line - 560) / 1.2}%`, color: COLORS[index] }}/>)}
        </div>
        <div className="neon-scale" aria-hidden="true"><span>560 nm</span><span>680 nm</span></div>
        <p className="neon-reference"><strong>氖参考谱</strong> {NEON_REFERENCE_LINES.join(' · ')} nm</p>
        {resolved ? <div className="neon-choices" role="group" aria-label="观测谱线">
          {CANDIDATES.map(line => <button type="button" key={line} className="secondary-button" aria-pressed={selected.includes(line)}
            disabled={selected.length === NEON_REFERENCE_LINES.length && !selected.includes(line)}
            onClick={() => toggleLine(line)}>{line} nm</button>)}
        </div> : <p className="neon-focus-hint" role="status">继续调高焦距，直到谱线分开。</p>}
        {checked && <p role="status">还有亮线没有吻合。按参考波长调整，再试一次。</p>}
        <p className="neon-note">示意光谱含模拟干扰，参考波长取自氖的实验数据。</p>
        <div className="neon-actions">
          <button type="button" className="text-button" onClick={onClose}>稍后再做</button>
          <button type="button" className="primary-button" disabled={!resolved || selected.length !== NEON_REFERENCE_LINES.length}
            onClick={confirm}>确认 {selected.length}/{NEON_REFERENCE_LINES.length} 条谱线</button>
        </div>
      </>}
    </div>
  </Modal>;
}
