import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { geoAlbersUsa, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import usStatesTopology from 'us-atlas/states-10m.json';
import {
  Activity,
  CloudLightning,
  Flame,
  Layers,
  Minus,
  Plane,
  Plus,
  Radio,
  RotateCcw,
  Wifi,
} from 'lucide-react';
import { STATE_BY_FIPS } from '../data/usStates';
import type {
  AirportStatus,
  IncidentCategory,
  PowerGridRegion,
  USIncident,
} from '../types/infrastructure';
import {
  CATEGORY_META,
  MAP_MAX_ZOOM,
  MAP_MIN_ZOOM,
  clampMapPan,
  computePinchTransform,
  computeWheelZoom,
} from '../utils/monitoring';

interface USInfrastructureMapProps {
  incidents: USIncident[];
  powerGrids: PowerGridRegion[];
  airports: AirportStatus[];
  selectedState: string | null;
  onSelectState: (stateCode: string | null) => void;
  selectedIncidentId: string | null;
  onSelectIncident: (incident: USIncident) => void;
  activeLayers: IncidentCategory[];
  onToggleLayer: (cat: IncidentCategory) => void;
  onResetLayers: () => void;
  darkMode: boolean;
}

const MAP_WIDTH = 960;
const MAP_HEIGHT = 560;
const DRAG_THRESHOLD_PX = 7;

const LAYER_GROUPS: { id: string; label: string; categories: IncidentCategory[]; icon: React.ReactNode }[] = [
  { id: 'weather', label: 'Weather', categories: ['weather'], icon: <CloudLightning className="w-3.5 h-3.5" /> },
  { id: 'fires', label: 'Wildfires', categories: ['fires'], icon: <Flame className="w-3.5 h-3.5" /> },
  { id: 'airports', label: 'FAA Airports', categories: ['airports'], icon: <Plane className="w-3.5 h-3.5" /> },
  { id: 'seismic', label: 'Seismic', categories: ['seismic'], icon: <Activity className="w-3.5 h-3.5" /> },
  { id: 'internet', label: 'Internet (IODA)', categories: ['internet'], icon: <Wifi className="w-3.5 h-3.5" /> },
  { id: 'eas', label: 'EAS / IPAWS', categories: ['eas'], icon: <Radio className="w-3.5 h-3.5" /> },
];

const GRID_CORRIDORS: { from: [number, number]; to: [number, number] }[] = [
  { from: [-122.42, 37.77], to: [-122.33, 47.61] },
  { from: [-122.42, 37.77], to: [-118.24, 34.05] },
  { from: [-118.24, 34.05], to: [-112.07, 33.45] },
  { from: [-112.07, 33.45], to: [-104.99, 39.74] },
  { from: [-104.99, 39.74], to: [-96.8, 32.78] },
  { from: [-96.8, 32.78], to: [-95.37, 29.76] },
  { from: [-96.8, 32.78], to: [-87.63, 41.88] },
  { from: [-87.63, 41.88], to: [-77.04, 38.91] },
  { from: [-77.04, 38.91], to: [-74.0, 40.71] },
  { from: [-74.0, 40.71], to: [-71.06, 42.36] },
  { from: [-84.39, 33.75], to: [-77.04, 38.91] },
  { from: [-84.39, 33.75], to: [-80.19, 25.76] },
];

const AIRPORT_LABEL_OFFSETS: Record<string, { dx: number; dy: number }> = {
  EWR: { dx: -15, dy: 4 },
  LGA: { dx: 11, dy: -11 },
  JFK: { dx: 16, dy: 8 },
};

function getMeetMetrics(rect: DOMRect) {
  const scale = Math.min(rect.width / MAP_WIDTH, rect.height / MAP_HEIGHT) || 1;
  const renderedW = MAP_WIDTH * scale;
  const renderedH = MAP_HEIGHT * scale;
  const offsetX = (rect.width - renderedW) / 2;
  const offsetY = (rect.height - renderedH) / 2;
  return { scale, offsetX, offsetY };
}

function getTouchPairMetrics(t1: Touch, t2: Touch, rect: DOMRect) {
  const dx = t2.clientX - t1.clientX;
  const dy = t2.clientY - t1.clientY;
  const distance = Math.hypot(dx, dy);
  const midClientX = (t1.clientX + t2.clientX) / 2;
  const midClientY = (t1.clientY + t2.clientY) / 2;
  const { scale, offsetX, offsetY } = getMeetMetrics(rect);
  return {
    distance,
    scale,
    midpointSvg: {
      x: (midClientX - rect.left - offsetX) / scale,
      y: (midClientY - rect.top - offsetY) / scale,
    },
  };
}

export const USInfrastructureMap: React.FC<USInfrastructureMapProps> = ({
  incidents,
  powerGrids,
  airports,
  selectedState,
  onSelectState,
  selectedIncidentId,
  onSelectIncident,
  activeLayers,
  onToggleLayer,
  onResetLayers,
  darkMode,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isPinching, setIsPinching] = useState(false);
  const [hoveredIncident, setHoveredIncident] = useState<USIncident | null>(null);
  const [hoveredStateCode, setHoveredStateCode] = useState<string | null>(null);
  const [showGridOverlay, setShowGridOverlay] = useState(true);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomRef = useRef(zoom);
  const panRef = useRef(pan);
  zoomRef.current = zoom;
  panRef.current = pan;

  const suppressClickUntilRef = useRef(0);

  const dragStartRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    panX: number;
    panY: number;
    scale: number;
    moved: boolean;
    captured: boolean;
  } | null>(null);

  const pinchStateRef = useRef<{
    startZoom: number;
    startPan: { x: number; y: number };
    startDistance: number;
    startMidpointSvg: { x: number; y: number };
  } | null>(null);

  const touchPanRef = useRef<{
    clientX: number;
    clientY: number;
    panX: number;
    panY: number;
    scale: number;
    moved: boolean;
  } | null>(null);

  const { stateFeatures, projection, pathGen } = useMemo(() => {
    const topo = usStatesTopology as unknown as Topology<{ states: GeometryCollection }>;
    const fc = feature(topo, topo.objects.states);
    const proj = geoAlbersUsa().fitSize([MAP_WIDTH - 32, MAP_HEIGHT - 28], fc);
    const [tx, ty] = proj.translate();
    proj.translate([tx + 16, ty + 14]);
    const pGen = geoPath(proj);
    return {
      stateFeatures: fc.features,
      projection: proj,
      pathGen: pGen,
    };
  }, []);

  const visibleIncidents = useMemo(
    () => incidents.filter((inc) => activeLayers.includes(inc.category)),
    [incidents, activeLayers]
  );

  const incidentsByState = useMemo(() => {
    const counts: Record<string, { total: number; critical: number }> = {};
    for (const inc of visibleIncidents) {
      if (!counts[inc.stateCode]) counts[inc.stateCode] = { total: 0, critical: 0 };
      counts[inc.stateCode].total += 1;
      if (inc.severity === 'critical' || inc.severity === 'high') {
        counts[inc.stateCode].critical += 1;
      }
    }
    return counts;
  }, [visibleIncidents]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (!svgRef.current) return;
      e.preventDefault();
      e.stopPropagation();

      const rect = svgRef.current.getBoundingClientRect();
      const { scale, offsetX, offsetY } = getMeetMetrics(rect);
      const cursorSvgX = (e.clientX - rect.left - offsetX) / scale;
      const cursorSvgY = (e.clientY - rect.top - offsetY) / scale;

      const result = computeWheelZoom({
        currentZoom: zoomRef.current,
        currentPan: panRef.current,
        deltaY: e.deltaY,
        cursorSvgX,
        cursorSvgY,
        mapWidth: MAP_WIDTH,
        mapHeight: MAP_HEIGHT,
      });

      zoomRef.current = result.zoom;
      panRef.current = result.pan;
      setZoom(result.zoom);
      setPan(result.pan);
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (!svgRef.current) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        e.stopPropagation();
        touchPanRef.current = null;
        const rect = svgRef.current.getBoundingClientRect();
        const pair = getTouchPairMetrics(e.touches[0], e.touches[1], rect);
        pinchStateRef.current = {
          startZoom: zoomRef.current,
          startPan: { ...panRef.current },
          startDistance: pair.distance,
          startMidpointSvg: pair.midpointSvg,
        };
        suppressClickUntilRef.current = Date.now() + 400;
        setIsPinching(true);
        setIsDragging(true);
        return;
      }

      if (e.touches.length === 1) {
        // Never call preventDefault() on single-finger touchstart so taps and 1x page scrolling work cleanly
        if (zoomRef.current <= 1.001) return;
        const targetEl = e.target as HTMLElement | null;
        if (targetEl?.closest('button')) return;

        const rect = svgRef.current.getBoundingClientRect();
        const { scale } = getMeetMetrics(rect);
        touchPanRef.current = {
          clientX: e.touches[0].clientX,
          clientY: e.touches[0].clientY,
          panX: panRef.current.x,
          panY: panRef.current.y,
          scale,
          moved: false,
        };
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!svgRef.current) return;

      if (e.touches.length >= 2) {
        e.preventDefault();
        e.stopPropagation();
        const rect = svgRef.current.getBoundingClientRect();
        const pair = getTouchPairMetrics(e.touches[0], e.touches[1], rect);

        if (!pinchStateRef.current) {
          touchPanRef.current = null;
          pinchStateRef.current = {
            startZoom: zoomRef.current,
            startPan: { ...panRef.current },
            startDistance: pair.distance,
            startMidpointSvg: pair.midpointSvg,
          };
          setIsPinching(true);
          setIsDragging(true);
        }

        const result = computePinchTransform({
          startZoom: pinchStateRef.current.startZoom,
          startPan: pinchStateRef.current.startPan,
          startDistance: pinchStateRef.current.startDistance,
          currentDistance: pair.distance,
          startMidpointSvg: pinchStateRef.current.startMidpointSvg,
          currentMidpointSvg: pair.midpointSvg,
          mapWidth: MAP_WIDTH,
          mapHeight: MAP_HEIGHT,
        });

        zoomRef.current = result.zoom;
        panRef.current = result.pan;
        setZoom(result.zoom);
        setPan(result.pan);
        suppressClickUntilRef.current = Date.now() + 400;
        return;
      }

      if (e.touches.length === 1 && touchPanRef.current && zoomRef.current > 1.001) {
        const rawDx = e.touches[0].clientX - touchPanRef.current.clientX;
        const rawDy = e.touches[0].clientY - touchPanRef.current.clientY;
        if (!touchPanRef.current.moved) {
          if (Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD_PX) {
            return;
          }
          touchPanRef.current.moved = true;
          suppressClickUntilRef.current = Date.now() + 300;
          setIsDragging(true);
        }
        e.preventDefault();
        const dxSvg = rawDx / touchPanRef.current.scale;
        const dySvg = rawDy / touchPanRef.current.scale;
        const clamped = clampMapPan(
          {
            x: touchPanRef.current.panX + dxSvg,
            y: touchPanRef.current.panY + dySvg,
          },
          zoomRef.current,
          MAP_WIDTH,
          MAP_HEIGHT
        );
        panRef.current = clamped;
        setPan(clamped);
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length >= 2 && svgRef.current) {
        const rect = svgRef.current.getBoundingClientRect();
        const pair = getTouchPairMetrics(e.touches[0], e.touches[1], rect);
        pinchStateRef.current = {
          startZoom: zoomRef.current,
          startPan: { ...panRef.current },
          startDistance: pair.distance,
          startMidpointSvg: pair.midpointSvg,
        };
        return;
      }

      if (pinchStateRef.current) {
        pinchStateRef.current = null;
        setIsPinching(false);
        suppressClickUntilRef.current = Date.now() + 300;

        if (e.touches.length === 1 && zoomRef.current > 1.001 && svgRef.current) {
          const rect = svgRef.current.getBoundingClientRect();
          const { scale } = getMeetMetrics(rect);
          touchPanRef.current = {
            clientX: e.touches[0].clientX,
            clientY: e.touches[0].clientY,
            panX: panRef.current.x,
            panY: panRef.current.y,
            scale,
            moved: true,
          };
          setIsDragging(true);
          return;
        }
      }

      if (e.touches.length === 0) {
        if (touchPanRef.current?.moved) {
          suppressClickUntilRef.current = Date.now() + 300;
        }
        touchPanRef.current = null;
        pinchStateRef.current = null;
        setIsPinching(false);
        setIsDragging(false);
      }
    };

    const handleSafariGesture = (e: Event) => {
      e.preventDefault();
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    el.addEventListener('touchstart', handleTouchStart, { passive: false });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    el.addEventListener('gesturestart', handleSafariGesture, { passive: false });
    el.addEventListener('gesturechange', handleSafariGesture, { passive: false });
    el.addEventListener('gestureend', handleSafariGesture, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchEnd);
      el.removeEventListener('gesturestart', handleSafariGesture);
      el.removeEventListener('gesturechange', handleSafariGesture);
      el.removeEventListener('gestureend', handleSafariGesture);
    };
  }, []);

  const handleZoomStep = useCallback((direction: 'in' | 'out') => {
    const prevZoom = zoomRef.current;
    const prevPan = panRef.current;
    const nextZoom = Number(
      Math.max(
        MAP_MIN_ZOOM,
        Math.min(MAP_MAX_ZOOM, direction === 'in' ? prevZoom * 1.35 : prevZoom / 1.35)
      ).toFixed(2)
    );
    const nextPan =
      nextZoom <= 1.001
        ? { x: 0, y: 0 }
        : clampMapPan(
            {
              x: (prevPan.x / prevZoom) * nextZoom,
              y: (prevPan.y / prevZoom) * nextZoom,
            },
            nextZoom,
            MAP_WIDTH,
            MAP_HEIGHT
          );
    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoom(nextZoom);
    setPan(nextPan);
  }, []);

  const handleResetView = useCallback(() => {
    pinchStateRef.current = null;
    touchPanRef.current = null;
    setIsPinching(false);
    setIsDragging(false);
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
    onSelectState(null);
  }, [onSelectState]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch') return;
    if (e.button !== 0) return;
    if (zoomRef.current <= 1.001) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const { scale } = getMeetMetrics(rect);
    // Defer setPointerCapture until movement exceeds DRAG_THRESHOLD_PX so clicks on blips & states fire normally
    dragStartRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      panX: panRef.current.x,
      panY: panRef.current.y,
      scale,
      moved: false,
      captured: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch') return;
    const drag = dragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const rawDx = e.clientX - drag.clientX;
    const rawDy = e.clientY - drag.clientY;
    if (!drag.moved) {
      if (Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD_PX) {
        return;
      }
      drag.moved = true;
      drag.captured = true;
      suppressClickUntilRef.current = Date.now() + 250;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer capture is unavailable
      }
      setIsDragging(true);
    }
    const dxSvg = rawDx / drag.scale;
    const dySvg = rawDy / drag.scale;
    const clamped = clampMapPan(
      {
        x: drag.panX + dxSvg,
        y: drag.panY + dySvg,
      },
      zoomRef.current,
      MAP_WIDTH,
      MAP_HEIGHT
    );
    panRef.current = clamped;
    setPan(clamped);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch') return;
    const drag = dragStartRef.current;
    if (drag?.captured) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore release errors
      }
    }
    const didMove = Boolean(drag?.moved);
    if (didMove) {
      suppressClickUntilRef.current = Date.now() + 250;
    }
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const toggleGroup = (cats: IncidentCategory[]) => {
    const allActive = cats.every((c) => activeLayers.includes(c));
    cats.forEach((c) => {
      const currentlyOn = activeLayers.includes(c);
      if (allActive && currentlyOn) onToggleLayer(c);
      if (!allActive && !currentlyOn) onToggleLayer(c);
    });
  };

  return (
    <div className="relative rounded-2xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B111E] overflow-hidden shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mr-1">
            <Layers className="w-3.5 h-3.5 text-cyan-500" />
            U.S. Layers
          </span>
          {LAYER_GROUPS.map((group) => {
            const isActive = group.categories.some((c) => activeLayers.includes(c));
            return (
              <button
                key={group.id}
                type="button"
                onClick={() => toggleGroup(group.categories)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/35'
                    : 'bg-transparent text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {group.icon}
                <span>{group.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowGridOverlay((v) => !v)}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showGridOverlay
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            Grid Corridors
          </button>

          <span
            data-testid="map-zoom-level"
            className="px-2 py-1 rounded-lg text-xs font-mono-tabular font-semibold border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 min-w-[46px] text-center"
            title="Current map zoom multiplier"
          >
            {zoom.toFixed(1)}x
          </span>

          <button
            type="button"
            onClick={() => handleZoomStep('in')}
            aria-label="Zoom in map"
            disabled={zoom >= MAP_MAX_ZOOM}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoomStep('out')}
            aria-label="Zoom out map"
            disabled={zoom <= MAP_MIN_ZOOM}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              handleResetView();
              onResetLayers();
            }}
            aria-label="Reset map view and layers"
            title="Reset view & layers"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        data-testid="us-map-viewport"
        className={`relative w-full aspect-[16/9.3] min-h-[340px] max-h-[540px] bg-slate-100/70 dark:bg-[#070B14] select-none overflow-hidden ${
          zoom > 1.001 || isPinching ? 'touch-none' : 'touch-pan-y'
        }`}
      >
        <div
          className="pointer-events-none absolute inset-0 opacity-35 dark:opacity-25"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgba(34, 211, 238, 0.25) 1px, transparent 0)',
            backgroundSize: '28px 28px',
          }}
        />

        <svg
          ref={svgRef}
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          preserveAspectRatio="xMidYMid meet"
          className={`w-full h-full ${
            zoom > 1.001
              ? isDragging
                ? 'cursor-grabbing'
                : 'cursor-grab'
              : 'cursor-default'
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          role="img"
          aria-label="Interactive United States critical infrastructure map"
        >
          <defs>
            <filter id="neonGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <g
            data-testid="us-map-transform"
            data-zoom={zoom.toFixed(2)}
            data-pan-x={Math.round(pan.x)}
            data-pan-y={Math.round(pan.y)}
            transform={`translate(${MAP_WIDTH / 2 + pan.x}, ${MAP_HEIGHT / 2 + pan.y}) scale(${zoom}) translate(${-MAP_WIDTH / 2}, ${-MAP_HEIGHT / 2})`}
          >
            {stateFeatures.map((feat) => {
              const fips = String(feat.id ?? '').padStart(2, '0');
              const stInfo = STATE_BY_FIPS[fips];
              const code = stInfo?.code ?? fips;
              const d = pathGen(feat) ?? '';
              if (!d) return null;

              const isSelected = selectedState === code;
              const isHovered = hoveredStateCode === code;
              const stateStats = incidentsByState[code];

              let fill = darkMode ? '#111A2E' : '#E2E8F0';
              if (stateStats && stateStats.critical > 0) {
                fill = darkMode ? '#1A243B' : '#DBEAFE';
              }
              if (isHovered) {
                fill = darkMode ? '#1E2D4A' : '#CBD5E1';
              }
              if (isSelected) {
                fill = darkMode ? '#0F354C' : '#BAE6FD';
              }

              const stroke = isSelected
                ? '#22D3EE'
                : darkMode
                  ? '#1E2D46'
                  : '#94A3B8';

              return (
                <path
                  key={fips}
                  d={d}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={(isSelected ? 1.8 : 0.85) / Math.sqrt(zoom)}
                  className="transition-colors duration-150 cursor-pointer"
                  onMouseEnter={() => setHoveredStateCode(code)}
                  onMouseLeave={() => setHoveredStateCode(null)}
                  onClick={() => {
                    if (dragStartRef.current?.moved || Date.now() < suppressClickUntilRef.current) return;
                    if (!stInfo) return;
                    onSelectState(selectedState === stInfo.code ? null : stInfo.code);
                  }}
                >
                  <title>{stInfo ? `${stInfo.name} (${stInfo.code})` : code}</title>
                </path>
              );
            })}

            {showGridOverlay &&
              GRID_CORRIDORS.map((seg, idx) => {
                const p1 = projection(seg.from);
                const p2 = projection(seg.to);
                if (!p1 || !p2) return null;
                return (
                  <line
                    key={idx}
                    x1={p1[0]}
                    y1={p1[1]}
                    x2={p2[0]}
                    y2={p2[1]}
                    stroke={darkMode ? '#22D3EE' : '#0284C7'}
                    strokeOpacity={darkMode ? 0.24 : 0.28}
                    strokeWidth={1.15 / Math.sqrt(zoom)}
                    strokeDasharray={`${5 / Math.sqrt(zoom)} ${4 / Math.sqrt(zoom)}`}
                    className="pointer-events-none"
                  />
                );
              })}

            {showGridOverlay &&
              powerGrids.map((grid) => {
                const coords = projection([grid.lng, grid.lat]);
                if (!coords) return null;
                const badgeColor =
                  grid.hasLiveFeed && grid.reachable
                    ? '#10B981'
                    : grid.hasLiveFeed
                      ? '#F59E0B'
                      : '#64748B';
                return (
                  <g
                    key={grid.id}
                    transform={`translate(${coords[0]}, ${coords[1]}) scale(${1 / Math.pow(zoom, 0.72)})`}
                    className="pointer-events-none"
                  >
                    <rect
                      x={-26}
                      y={-9}
                      width={52}
                      height={17}
                      rx={4}
                      fill={darkMode ? 'rgba(7, 11, 20, 0.86)' : 'rgba(255, 255, 255, 0.94)'}
                      stroke={badgeColor}
                      strokeOpacity={grid.hasLiveFeed ? 0.8 : 0.45}
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={3}
                      textAnchor="middle"
                      fontSize={8}
                      fontWeight={700}
                      fontFamily="JetBrains Mono, monospace"
                      fill={darkMode ? '#E2E8F0' : '#0F172A'}
                    >
                      {grid.isoCode}
                    </text>
                  </g>
                );
              })}

            {activeLayers.includes('airports') &&
              airports
                .filter((a) => a.status !== 'open' && a.status !== 'unknown')
                .map((ap) => {
                  const coords = projection([ap.lng, ap.lat]);
                  if (!coords) return null;
                  const color =
                    ap.status === 'closed' || ap.status === 'ground-stop' ? '#EF4444' : '#FB923C';
                  const offset = AIRPORT_LABEL_OFFSETS[ap.code] ?? { dx: 0, dy: 0 };
                  const invScale = 1 / Math.pow(zoom, 0.75);
                  return (
                    <g
                      key={ap.code}
                      transform={`translate(${coords[0] + offset.dx * invScale}, ${coords[1] + offset.dy * invScale}) scale(${invScale})`}
                      className="pointer-events-none"
                    >
                      <circle r={8} fill={color} fillOpacity={0.22} stroke={color} strokeWidth={1.2} />
                      <text
                        y={3}
                        textAnchor="middle"
                        fontSize={7.5}
                        fontWeight={700}
                        fontFamily="JetBrains Mono, monospace"
                        fill={darkMode ? '#FFFFFF' : '#0F172A'}
                      >
                        {ap.code}
                      </text>
                    </g>
                  );
                })}

            {visibleIncidents.map((inc) => {
              const coords = projection([inc.lng, inc.lat]);
              if (!coords) return null;
              const meta = CATEGORY_META[inc.category];
              const isSelected = selectedIncidentId === inc.id;
              const isCritical = inc.severity === 'critical';
              const markerScale = 1 / Math.pow(zoom, 0.65);
              const baseRadius = isSelected ? 7.8 : isCritical ? 6.4 : inc.severity === 'high' ? 5.6 : 4.6;

              return (
                <g
                  key={inc.id}
                  data-testid="map-incident-blip"
                  data-incident-id={inc.id}
                  transform={`translate(${coords[0]}, ${coords[1]}) scale(${markerScale})`}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIncident(inc)}
                  onMouseLeave={() => setHoveredIncident((prev) => (prev?.id === inc.id ? null : prev))}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (dragStartRef.current?.moved || Date.now() < suppressClickUntilRef.current) return;
                    onSelectIncident(inc);
                  }}
                >
                  <circle r={Math.max(baseRadius + 6, 12)} fill="transparent" />
                  {(isCritical || isSelected) && (
                    <circle
                      r={baseRadius + 7}
                      fill={meta.colorHex}
                      fillOpacity={0.2}
                      className="animate-ping"
                      style={{ animationDuration: '2.4s' }}
                    />
                  )}
                  <circle
                    r={baseRadius + 3}
                    fill={meta.colorHex}
                    fillOpacity={0.24}
                  />
                  <circle
                    r={baseRadius}
                    fill={meta.colorHex}
                    stroke={darkMode ? '#070B14' : '#FFFFFF'}
                    strokeWidth={1.6}
                    filter={darkMode ? 'url(#neonGlow)' : undefined}
                  />
                </g>
              );
            })}
          </g>
        </svg>

        {selectedState && (
          <div className="absolute top-3 left-3 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-cyan-500/45 shadow-sm backdrop-blur">
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Filtered: {selectedState}
            </span>
            <button
              type="button"
              onClick={() => onSelectState(null)}
              className="text-xs text-cyan-600 dark:text-cyan-400 hover:underline font-medium cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {hoveredIncident && (
          <div className="pointer-events-none absolute bottom-3 left-3 max-w-xs rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 px-3.5 py-2.5 shadow-lg backdrop-blur">
            <div className="flex items-center gap-2 mb-1">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: CATEGORY_META[hoveredIncident.category].colorHex }}
              />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {CATEGORY_META[hoveredIncident.category].label} · {hoveredIncident.stateCode}
              </span>
            </div>
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
              {hoveredIncident.title}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 line-clamp-2">
              {hoveredIncident.summary}
            </p>
            <p className="text-[10px] text-cyan-600 dark:text-cyan-400 mt-1 font-medium">
              Source: {hoveredIncident.source} · Click marker for details
            </p>
          </div>
        )}

        <div className="hidden sm:flex items-center gap-3 absolute bottom-3 right-3 px-3 py-1.5 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800/80 text-[11px] text-slate-600 dark:text-slate-300 backdrop-blur">
          <span className="text-slate-400 dark:text-slate-500 border-r border-slate-200 dark:border-slate-700 pr-2.5">
            Scroll or pinch to zoom · Drag to pan
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-sky-400" /> Weather
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-rose-500" /> Fire / EAS
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500" /> Seismic
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-cyan-400" /> Internet
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-orange-400" /> FAA
          </span>
        </div>
      </div>
    </div>
  );
};
