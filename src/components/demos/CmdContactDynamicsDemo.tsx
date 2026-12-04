import { useMemo, useState, type ChangeEvent, type ReactNode } from "react";

// Illustrative 1-DoF contact model for /whatiscmd/ (ported from the standalone
// "Contact Dynamics Explorer"). A rigid joint is reduced to normal displacement
// x = r q with reflected mass m = (J_L + N^2 J_m) / r^2.
//   Initial contact: mass hits a rigid surface at v0 through a unilateral
//   Kelvin-Voigt pad F = max(0, kx + cv); motor torque and feedback are zero.
//   Maintained contact: |H_c H_a| with H_c = (cs + k) / (ms^2 + (b + c)s + k)
//   and a first-order torque loop H_a = 1 / (1 + s / w_a).

type View = "impact" | "frequency";
type Params = { ratio: number; k: number; c: number; fs: number; fa: number; v0: number };

const CONST = { jm: 1e-5, jl: 4e-4, r: 0.04, b: 1.5, kRef: 8000, cRef: 16 };
const COLORS = { ref: "#81939b", sel: "#187c83", loop: "#c17737", nyq: "#6b7a80" };
const W = 640;
const H = 300;
const L = 56;
const R = W - 14;
const T = 14;
const B = H - 40;

const massOf = (ratio: number) => (CONST.jl + ratio * ratio * CONST.jm) / CONST.r ** 2;

function impact(m: number, k: number, c: number, v0: number) {
  const dt = 2.5e-5;
  const steps = Math.round(0.2 / dt);
  let v = v0;
  let x = 0;
  let peak = 0;
  let tPeak = 0;
  let touched = false;
  let done = false;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i * dt;
    let F = 0;
    if (!done) {
      if (x >= 0) {
        F = Math.max(0, k * x + c * v);
        if (F > 0) touched = true;
      }
      if (touched && x < 0 && v < 0) {
        done = true;
        F = 0;
      }
      if (F > peak) {
        peak = F;
        tPeak = t;
      }
    }
    if (i % 8 === 0) pts.push([t, F]);
    if (!done) {
      v -= (F / m) * dt;
      x += v * dt;
    }
  }
  return { pts, peak, tPeak };
}

const db = (v: number) => 20 * Math.log10(Math.max(1e-7, v));
function contactGain(f: number, m: number, k: number, c: number) {
  const w = 2 * Math.PI * f;
  return Math.hypot(k, w * c) / Math.hypot(k - m * w * w, w * (CONST.b + c));
}
const loopGain = (f: number, fa: number) => 1 / Math.sqrt(1 + (f / fa) ** 2);

const path = (pts: [number, number][], X: (v: number) => number, Y: (v: number) => number) =>
  pts
    .filter(([, y]) => Number.isFinite(y))
    .map(([x, y], i) => `${i ? "L" : "M"}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`)
    .join("");

const fmt = (v: number, d = 1) => v.toFixed(d);

export default function CmdContactDynamicsDemo() {
  const [view, setView] = useState<View>("impact");
  const [p, setP] = useState<Params>({ ratio: 9, k: 3000, c: 24, fs: 500, fa: 50, v0: 120 });
  const m = massOf(p.ratio);
  const set = (key: keyof Params) => (e: ChangeEvent<HTMLInputElement>) => setP({ ...p, [key]: +e.target.value });

  const imp = useMemo(() => {
    const ref = impact(m, CONST.kRef, CONST.cRef, p.v0 / 1000);
    const sel = impact(m, p.k, p.c, p.v0 / 1000);
    return { ref, sel };
  }, [m, p.k, p.c, p.v0]);

  const freq = useMemo(() => {
    const rows: { f: number; contact: number; loop: number; total: number }[] = [];
    for (let i = 0; i < 250; i++) {
      const f = 0.5 * 1000 ** (i / 249);
      const hc = contactGain(f, m, p.k, p.c);
      const ha = loopGain(f, p.fa);
      rows.push({ f, contact: db(hc), loop: db(ha), total: db(hc * ha) });
    }
    return rows;
  }, [m, p.k, p.c, p.fa]);

  const slider = (key: keyof Params, label: string, min: number, max: number, step: number, value: string) => (
    <div className="foc-control" key={key}>
      <label>
        <span>{label}</span> <strong>{value}</strong>
      </label>
      <input type="range" min={min} max={max} step={step} value={p[key]} onChange={set(key)} />
    </div>
  );

  let chart: ReactNode;
  let readout: ReactNode;
  let legend: ReactNode;

  if (view === "impact") {
    const { ref, sel } = imp;
    const fMax = Math.max(ref.peak, sel.peak, 0.1) * 1.15;
    const tMax = Math.min(0.2, Math.max(0.045, ref.tPeak * 2.9, sel.tPeak * 2.9));
    const X = (t: number) => L + (t / tMax) * (R - L);
    const Y = (F: number) => B - (F / fMax) * (B - T);
    const nUpdates = Math.floor(tMax * p.fs);
    const stride = Math.max(1, Math.ceil(nUpdates / 60));
    const updates = Array.from({ length: Math.floor(nUpdates / stride) }, (_, i) => ((i + 1) * stride) / p.fs);
    const before = Math.floor(sel.tPeak * p.fs);
    chart = (
      <svg viewBox={`0 0 ${W} ${H}`} className="foc-chart" role="img" aria-label="Contact force after first touch for the reference and selected pads">
        {updates.map((t) => (
          <line key={t} x1={X(t)} x2={X(t)} y1={T} y2={B} stroke={COLORS.loop} strokeOpacity={0.2} />
        ))}
        <g className="foc-axes">
          <line x1={L} x2={R} y1={B} y2={B} />
          <line x1={L} x2={L} y1={T} y2={B} />
          {Array.from({ length: 6 }, (_, i) => (i * tMax) / 5).map((t) => (
            <text key={t} x={X(t)} y={B + 15} textAnchor="middle">
              {fmt(t * 1000, 0)}
            </text>
          ))}
          {Array.from({ length: 5 }, (_, i) => (i * fMax) / 4).map((F) => (
            <text key={F} x={L - 7} y={Y(F) + 4} textAnchor="end">
              {fmt(F, F < 10 ? 1 : 0)}
            </text>
          ))}
          <text x={(L + R) / 2} y={H - 6} textAnchor="middle">
            Time after first touch (ms)
          </text>
          <text x={14} y={(T + B) / 2} textAnchor="middle" transform={`rotate(-90 14 ${(T + B) / 2})`}>
            Contact force (N)
          </text>
        </g>
        <path d={path(ref.pts.filter(([t]) => t <= tMax), X, Y)} fill="none" stroke={COLORS.ref} strokeWidth={2.2} strokeDasharray="6 5" />
        <path d={path(sel.pts.filter(([t]) => t <= tMax), X, Y)} fill="none" stroke={COLORS.sel} strokeWidth={2.8} strokeLinejoin="round" />
      </svg>
    );
    legend = (
      <>
        <span><i style={{ borderTop: `2px dashed ${COLORS.ref}` }} />Reference pad: k = 8 kN/m, c = 16 N·s/m</span>
        <span><i style={{ borderTop: `3px solid ${COLORS.sel}` }} />Selected pad</span>
        <span><i style={{ borderLeft: `2px solid ${COLORS.loop}`, opacity: 0.5, width: 0, height: 12 }} />Control update instants</span>
      </>
    );
    readout = (
      <output className="can-readout" aria-live="polite">
        <span>Peak force · selected<strong>{fmt(sel.peak)} N</strong></span>
        <span>Peak force · reference<strong>{fmt(ref.peak)} N</strong></span>
        <span>Time to peak<strong>{fmt(sel.tPeak * 1000)} ms</strong></span>
        <span>Updates before peak<strong>{before}</strong></span>
        <span>Reflected mass<strong>{fmt(m, 2)} kg</strong></span>
      </output>
    );
  } else {
    const yMin = -70;
    const yMax = 30;
    const X = (f: number) => L + (Math.log10(f / 0.5) / 3) * (R - L);
    const Y = (g: number) => B - ((g - yMin) / (yMax - yMin)) * (B - T);
    const nyq = p.fs / 2;
    const fn = Math.sqrt(p.k / m) / (2 * Math.PI);
    const peak = freq.reduce((a, r) => (r.contact > a.contact ? r : a), freq[0]);
    const at100 = db(contactGain(100, m, p.k, p.c) * loopGain(100, p.fa));
    const marker = (f: number, label: string, color: string, dash: string, dy: number) =>
      f > 0.5 && f < 500 ? (
        <g>
          <line x1={X(f)} x2={X(f)} y1={T} y2={B} stroke={color} strokeWidth={1.2} strokeDasharray={dash} />
          <text x={X(f) + (X(f) > R - 120 ? -5 : 5)} y={T + dy} textAnchor={X(f) > R - 120 ? "end" : "start"} className="foc-chart-tag" fill={color} style={{ fill: color }}>
            {label}
          </text>
        </g>
      ) : null;
    chart = (
      <svg viewBox={`0 0 ${W} ${H}`} className="foc-chart" role="img" aria-label="Normalized force transfer from actuator command to contact force">
        <g className="foc-axes">
          {[-60, -40, -20, 0, 20].map((g) => (
            <g key={g}>
              <line x1={L} x2={R} y1={Y(g)} y2={Y(g)} strokeDasharray="3 4" />
              <text x={L - 7} y={Y(g) + 4} textAnchor="end">
                {g}
              </text>
            </g>
          ))}
          {[0.5, 1, 3, 10, 30, 100, 300].map((f) => (
            <text key={f} x={X(f)} y={B + 15} textAnchor="middle">
              {f}
            </text>
          ))}
          <line x1={L} x2={R} y1={B} y2={B} />
          <line x1={L} x2={L} y1={T} y2={B} />
          <text x={(L + R) / 2} y={H - 6} textAnchor="middle">
            Frequency (Hz)
          </text>
          <text x={14} y={(T + B) / 2} textAnchor="middle" transform={`rotate(-90 14 ${(T + B) / 2})`}>
            Gain re. DC (dB)
          </text>
        </g>
        {marker(p.fa, "torque-loop bandwidth", COLORS.loop, "5 4", 12)}
        {marker(nyq, "Nyquist fs/2", COLORS.nyq, "2 3", 28)}
        <path d={path(freq.map((r) => [r.f, r.contact]), X, Y)} fill="none" stroke={COLORS.ref} strokeWidth={2.2} strokeDasharray="6 5" />
        <path d={path(freq.map((r) => [r.f, r.loop]), X, Y)} fill="none" stroke={COLORS.loop} strokeWidth={2} strokeDasharray="6 5" />
        <path d={path(freq.map((r) => [r.f, r.total]), X, Y)} fill="none" stroke={COLORS.sel} strokeWidth={2.8} strokeLinejoin="round" />
      </svg>
    );
    legend = (
      <>
        <span><i style={{ borderTop: `2px dashed ${COLORS.ref}` }} />Contact path H<sub>c</sub></span>
        <span><i style={{ borderTop: `2px dashed ${COLORS.loop}` }} />Torque loop H<sub>a</sub></span>
        <span><i style={{ borderTop: `3px solid ${COLORS.sel}` }} />Combined</span>
      </>
    );
    readout = (
      <output className="can-readout" aria-live="polite">
        <span>Undamped contact frequency<strong>{fmt(fn)} Hz</strong></span>
        <span>Contact-path peak<strong>{fmt(peak.contact)} dB at {fmt(peak.f, peak.f < 10 ? 1 : 0)} Hz</strong></span>
        <span>Combined gain at 100 Hz<strong>{fmt(at100)} dB</strong></span>
        <span>Reflected mass<strong>{fmt(m, 2)} kg</strong></span>
      </output>
    );
  }

  return (
    <section className="signal-demo foc-demo cmd-dyn-demo" aria-label="Contact dynamics explorer">
      <header className="signal-demo-heading">
        <span className="eyebrow">Interactive example · illustrative 1-DoF model</span>
        <h3>{view === "impact" ? "The same collision through different reflected inertia and pads" : "What reaches the contact from the actuator command"}</h3>
      </header>

      <div className="can-bit-select" role="group" aria-label="View">
        <button type="button" aria-pressed={view === "impact"} onClick={() => setView("impact")}>
          Initial contact
        </button>
        <button type="button" aria-pressed={view === "frequency"} onClick={() => setView("frequency")}>
          Maintained contact
        </button>
      </div>

      <div className="foc-controls">
        {slider("ratio", "Gear ratio N", 3, 40, 1, `${p.ratio}:1`)}
        {slider("k", "Pad stiffness k", 500, 20000, 250, `${p.k.toLocaleString("en-US")} N/m`)}
        {slider("c", "Pad damping c", 0, 120, 2, `${p.c} N·s/m`)}
        {slider("fs", "Control update rate", 100, 2000, 100, `${p.fs} Hz`)}
        {view === "impact"
          ? slider("v0", "Impact speed", 20, 300, 10, `${p.v0} mm/s`)
          : slider("fa", "Torque-loop bandwidth", 5, 250, 5, `${p.fa} Hz`)}
      </div>

      <div className="cmd-dyn-legend">{legend}</div>
      {chart}
      {readout}

      <details className="demo-model-details">
        <summary>Model and interpretation</summary>
        <p className="demo-model-note">
          A rigid 1-DoF joint is reduced to normal displacement x = r q, with reflected mass m = (J<sub>L</sub> + N²J<sub>m</sub>)/r², J<sub>m</sub> = 1×10⁻⁵ kg·m², J<sub>L</sub> = 4×10⁻⁴ kg·m², r = 0.04 m.
          Only inertia changes with N here; torque multiplication, friction, and gear efficiency are left out.
        </p>
        <p className="demo-model-note">
          Initial contact: the mass strikes a rigid surface at the impact speed through a unilateral Kelvin–Voigt pad, F = max(0, kx + cv), with motor torque and feedback held at zero. The orange marks are
          controller update instants; they do not model contact detection or any corrective action. A Kelvin–Voigt pad jumps to c·v₀ at first touch, so a soft, heavily damped pad can peak at the instant of
          contact.
        </p>
        <p className="demo-model-note">
          Maintained contact: linearized transfer from an actuator-side force to contact force, H<sub>c</sub>(s) = (cs + k)/(ms² + (b + c)s + k) with b = 1.5 N·s/m, times a first-order torque loop H
          <sub>a</sub>(s) = 1/(1 + s/ω<sub>a</sub>). Every curve is normalized to its zero-frequency gain. The Nyquist line bounds what a sampled loop can represent; it is not a stability or passivity
          prediction. This is a teaching model, not measured data: real fingertip contact depends on geometry, location, preload, and loading history.
        </p>
      </details>
    </section>
  );
}
