import { useMemo } from 'react';
import { useStore } from './store';
import { analyze } from './core/engine';
import { MapView } from './map/MapView';
import { Panel } from './ui/Panel';

export default function App() {
  const ring = useStore((s) => s.ring);
  const roadEdge = useStore((s) => s.roadEdge);
  const W = useStore((s) => s.W);
  const type = useStore((s) => s.type);
  const zoneId = useStore((s) => s.zoneId);
  const analysis = useMemo(() => analyze({ ring, roadEdge, W, type, zoneId }), [ring, roadEdge, W, type, zoneId]);
  return (
    <div className="app">
      <MapView analysis={analysis} />
      <Panel analysis={analysis} />
      <div className="legend">
        <span><i style={{ background: '#e8590c' }} />Road edge</span>
        <span><i style={{ background: '#2f7de1', opacity: 0.5 }} />Allowed volume</span>
        <span><i style={{ background: '#f4efe6', border: '1px solid #999' }} />Residential</span>
        <span><i style={{ background: '#a7adb5' }} />Parking</span>
        <span><i style={{ background: '#d9c9a3' }} />Lobby</span>
      </div>
    </div>
  );
}
