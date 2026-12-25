import React from 'react';
import { DamageType, InspectionDamageMarker, VehicleViewKey } from '../types/erp';

export const VEHICLE_VIEWS: { key: VehicleViewKey; label: string }[] = [
  { key: 'front', label: 'Frente' },
  { key: 'rear', label: 'Traseira' },
  { key: 'right', label: 'Lateral Direita' },
  { key: 'left', label: 'Lateral Esquerda' },
  { key: 'top', label: 'Superior' },
  { key: 'interior', label: 'Interior' },
];

export const DAMAGE_TYPE_META: Record<
  DamageType,
  { label: string; short: string; color: string; bgClass: string }
> = {
  scratch: { label: 'Risco', short: 'R', color: '#EAB308', bgClass: 'bg-yellow-500 text-zinc-950' },
  dent: { label: 'Amassado', short: 'A', color: '#F97316', bgClass: 'bg-orange-500 text-white' },
  broken: { label: 'Partido', short: 'P', color: '#EF4444', bgClass: 'bg-red-600 text-white' },
  stained: { label: 'Manchado', short: 'M', color: '#8B5CF6', bgClass: 'bg-violet-600 text-white' },
  malfunction: { label: 'Avaria', short: 'AV', color: '#0EA5E9', bgClass: 'bg-sky-600 text-white' },
  missing_part: { label: 'Peça em falta', short: 'PF', color: '#EC4899', bgClass: 'bg-pink-600 text-white' },
  severe: { label: 'Dano grave', short: 'DG', color: '#991B1B', bgClass: 'bg-red-900 text-white' },
};

interface VehicleDamageMapProps {
  activeView: VehicleViewKey;
  onChangeView: (view: VehicleViewKey) => void;
  markers: InspectionDamageMarker[];
  comparisonMarkers?: InspectionDamageMarker[]; // delivery markers shown as faint reference on return
  selectedMarkerId?: string | null;
  onSelectMarker: (id: string) => void;
  onPlaceMarker?: (view: VehicleViewKey, xPct: number, yPct: number) => void;
  readOnly?: boolean;
}

const ViewSilhouette: React.FC<{ view: VehicleViewKey }> = ({ view }) => {
  const stroke = 'currentColor';
  if (view === 'front') {
    return (
      <g fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        {/* Roof & Windshield */}
        <path d="M115 58 Q200 42 285 58 L312 108 L88 108 Z" fill="currentColor" fillOpacity="0.04" />
        {/* Hood & Body */}
        <path d="M62 114 Q65 104 88 104 L312 104 Q335 104 338 114 L344 172 Q344 188 326 190 L74 190 Q56 188 56 172 Z" fill="currentColor" fillOpacity="0.06" />
        {/* Mirrors */}
        <rect x="46" y="96" width="22" height="12" rx="4" />
        <rect x="332" y="96" width="22" height="12" rx="4" />
        {/* Headlights */}
        <path d="M74 128 L122 124 L116 144 L72 142 Z" fill="#C6A15B" fillOpacity="0.22" />
        <path d="M326 128 L278 124 L284 144 L328 142 Z" fill="#C6A15B" fillOpacity="0.22" />
        {/* Grille & Plate */}
        <rect x="148" y="132" width="104" height="24" rx="6" />
        <rect x="166" y="164" width="68" height="16" rx="2" strokeDasharray="3 2" />
        {/* Tires */}
        <rect x="70" y="188" width="38" height="24" rx="5" fill="currentColor" fillOpacity="0.16" />
        <rect x="292" y="188" width="38" height="24" rx="5" fill="currentColor" fillOpacity="0.16" />
      </g>
    );
  }
  if (view === 'rear') {
    return (
      <g fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M112 58 Q200 46 288 58 L310 106 L90 106 Z" fill="currentColor" fillOpacity="0.04" />
        <path d="M64 108 L336 108 L342 174 Q342 188 324 190 L76 190 Q58 188 58 174 Z" fill="currentColor" fillOpacity="0.06" />
        {/* Taillights */}
        <rect x="70" y="118" width="52" height="20" rx="4" fill="#EF4444" fillOpacity="0.22" />
        <rect x="278" y="118" width="52" height="20" rx="4" fill="#EF4444" fillOpacity="0.22" />
        {/* Trunk line & Plate */}
        <line x1="122" y1="128" x2="278" y2="128" strokeOpacity="0.4" />
        <rect x="166" y="144" width="68" height="18" rx="2" strokeDasharray="3 2" />
        {/* Exhausts */}
        <circle cx="104" cy="180" r="6" />
        <circle cx="296" cy="180" r="6" />
        {/* Tires */}
        <rect x="72" y="188" width="38" height="24" rx="5" fill="currentColor" fillOpacity="0.16" />
        <rect x="290" y="188" width="38" height="24" rx="5" fill="currentColor" fillOpacity="0.16" />
      </g>
    );
  }
  if (view === 'right' || view === 'left') {
    const flip = view === 'left';
    return (
      <g
        transform={flip ? 'translate(400, 0) scale(-1, 1)' : undefined}
        fill="none"
        stroke={stroke}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {/* Main side profile */}
        <path
          d="M42 162 L46 126 Q56 112 96 108 L142 66 Q205 56 274 68 L322 108 L354 118 Q364 126 362 162 L334 166 A30 30 0 0 0 274 166 L132 166 A30 30 0 0 0 72 166 Z"
          fill="currentColor"
          fillOpacity="0.06"
        />
        {/* Windows */}
        <path d="M148 74 L212 72 L212 106 L112 106 Z" fill="currentColor" fillOpacity="0.04" />
        <path d="M220 72 L268 75 L304 106 L220 106 Z" fill="currentColor" fillOpacity="0.04" />
        {/* Door seams & handles */}
        <line x1="214" y1="106" x2="214" y2="164" strokeOpacity="0.5" />
        <line x1="128" y1="112" x2="128" y2="156" strokeOpacity="0.35" />
        <line x1="296" y1="112" x2="296" y2="156" strokeOpacity="0.35" />
        <line x1="184" y1="122" x2="202" y2="122" />
        <line x1="262" y1="122" x2="280" y2="122" />
        {/* Wheels */}
        <circle cx="102" cy="166" r="26" fill="currentColor" fillOpacity="0.12" />
        <circle cx="102" cy="166" r="12" />
        <circle cx="304" cy="166" r="26" fill="currentColor" fillOpacity="0.12" />
        <circle cx="304" cy="166" r="12" />
      </g>
    );
  }
  if (view === 'top') {
    return (
      <g fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        {/* Top outline (front on left) */}
        <rect x="52" y="54" width="296" height="122" rx="34" fill="currentColor" fillOpacity="0.06" />
        {/* Windshield & Rear glass */}
        <path d="M126 64 Q142 115 126 166 L158 162 Q168 115 158 68 Z" fill="currentColor" fillOpacity="0.08" />
        <path d="M266 68 Q256 115 266 162 L292 164 Q282 115 292 66 Z" fill="currentColor" fillOpacity="0.08" />
        {/* Roof */}
        <rect x="164" y="72" width="96" height="86" rx="10" strokeOpacity="0.5" />
        {/* Mirrors */}
        <rect x="132" y="38" width="16" height="16" rx="4" />
        <rect x="132" y="176" width="16" height="16" rx="4" />
        {/* Hood lines */}
        <line x1="66" y1="86" x2="122" y2="80" strokeOpacity="0.35" />
        <line x1="66" y1="144" x2="122" y2="150" strokeOpacity="0.35" />
        <text x="82" y="119" fontSize="10" fill="currentColor" fillOpacity="0.5" stroke="none">
          FRENTE
        </text>
      </g>
    );
  }
  // Interior view
  return (
    <g fill="none" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      {/* Cabin frame */}
      <rect x="64" y="32" width="272" height="166" rx="26" fill="currentColor" fillOpacity="0.04" />
      {/* Dashboard */}
      <path d="M78 52 Q200 38 322 52 L316 80 L84 80 Z" fill="currentColor" fillOpacity="0.08" />
      {/* Steering wheel */}
      <circle cx="136" cy="70" r="16" />
      <circle cx="136" cy="70" r="4" />
      {/* Center console */}
      <rect x="184" y="84" width="32" height="54" rx="6" />
      {/* Front seats */}
      <rect x="104" y="96" width="58" height="44" rx="10" fill="currentColor" fillOpacity="0.08" />
      <rect x="238" y="96" width="58" height="44" rx="10" fill="currentColor" fillOpacity="0.08" />
      {/* Rear bench */}
      <rect x="96" y="152" width="208" height="34" rx="10" fill="currentColor" fillOpacity="0.08" />
      <line x1="166" y1="152" x2="166" y2="186" strokeOpacity="0.4" />
      <line x1="234" y1="152" x2="234" y2="186" strokeOpacity="0.4" />
    </g>
  );
};

export const VehicleDamageMap: React.FC<VehicleDamageMapProps> = ({
  activeView,
  onChangeView,
  markers,
  comparisonMarkers = [],
  selectedMarkerId,
  onSelectMarker,
  onPlaceMarker,
  readOnly = false,
}) => {
  const viewMarkers = markers.filter((m) => m.view === activeView);
  const prevMarkers = comparisonMarkers.filter((m) => m.view === activeView);

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (readOnly || !onPlaceMarker) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xPct = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10;
    const yPct = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10;
    onPlaceMarker(activeView, Math.min(97, Math.max(3, xPct)), Math.min(97, Math.max(3, yPct)));
  };

  return (
    <div className="space-y-3">
      {/* 6 View Selector Tabs */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
        {VEHICLE_VIEWS.map((v) => {
          const count = markers.filter((m) => m.view === v.key).length;
          const isActive = activeView === v.key;
          return (
            <button
              key={v.key}
              type="button"
              onClick={() => onChangeView(v.key)}
              className={`px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                isActive
                  ? 'bg-zinc-950 text-[#D4AF37] border-[#C6A15B] dark:bg-[#C6A15B] dark:text-zinc-950'
                  : 'bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800 hover:border-[#C6A15B]'
              }`}
            >
              <span className="truncate">{v.label}</span>
              {count > 0 && (
                <span className="font-mono text-[10px] px-1 rounded bg-red-600 text-white">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Interactive SVG Canvas */}
      <div className="relative rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 select-none">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Vista: {VEHICLE_VIEWS.find((v) => v.key === activeView)?.label}
          </span>
          {!readOnly && (
            <span className="text-[11px] text-[#9A7732] dark:text-[#D4AF37]">
              Toque ou clique diretamente na viatura para assinalar dano
            </span>
          )}
        </div>

        <svg
          viewBox="0 0 400 230"
          onClick={handleSvgClick}
          className={`w-full h-auto max-h-[290px] text-zinc-700 dark:text-zinc-300 ${
            readOnly ? '' : 'cursor-crosshair'
          }`}
        >
          {/* Subtle technical grid */}
          <defs>
            <pattern id="safGrid" width="20" height="20" patternUnits="userSpaceOnUse">
              <path
                d="M 20 0 L 0 0 0 20"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.06"
                strokeWidth="0.7"
              />
            </pattern>
          </defs>
          <rect x="0" y="0" width="400" height="230" fill="url(#safGrid)" rx="10" />

          <ViewSilhouette view={activeView} />

          {/* Delivery baseline markers (comparison reference) */}
          {prevMarkers.map((pm, idx) => (
            <g key={`prev_${pm.id}`} opacity="0.45">
              <circle
                cx={(pm.x / 100) * 400}
                cy={(pm.y / 100) * 230}
                r="9"
                fill="#71717A"
                stroke="#ffffff"
                strokeWidth="1.5"
                strokeDasharray="2 2"
              />
              <text
                x={(pm.x / 100) * 400}
                y={(pm.y / 100) * 230 + 3}
                textAnchor="middle"
                fontSize="8"
                fontWeight="bold"
                fill="#ffffff"
              >
                E{idx + 1}
              </text>
            </g>
          ))}

          {/* Current inspection markers */}
          {viewMarkers.map((m) => {
            const globalIdx = markers.findIndex((item) => item.id === m.id) + 1;
            const meta = DAMAGE_TYPE_META[m.damageType] || DAMAGE_TYPE_META.scratch;
            const cx = (m.x / 100) * 400;
            const cy = (m.y / 100) * 230;
            const isSelected = selectedMarkerId === m.id;
            return (
              <g
                key={m.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectMarker(m.id);
                }}
                className="cursor-pointer"
              >
                {isSelected && (
                  <circle cx={cx} cy={cy} r="15" fill="none" stroke="#C6A15B" strokeWidth="2.5" />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r="10"
                  fill={meta.color}
                  stroke="#ffffff"
                  strokeWidth="2"
                />
                <text
                  x={cx}
                  y={cy + 3.5}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="bold"
                  fill="#ffffff"
                >
                  {globalIdx}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Legend */}
        <div className="mt-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
          {(Object.entries(DAMAGE_TYPE_META) as [DamageType, (typeof DAMAGE_TYPE_META)[DamageType]][]).map(
            ([k, meta]) => (
              <span key={k} className="inline-flex items-center gap-1">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{ backgroundColor: meta.color }}
                />
                {meta.label}
              </span>
            )
          )}
          {comparisonMarkers.length > 0 && (
            <span className="inline-flex items-center gap-1 text-zinc-400">
              <span className="w-2.5 h-2.5 rounded-full inline-block bg-zinc-500 opacity-50" />
              E# = Dano prévio na Entrega
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
