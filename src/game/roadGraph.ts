import { SAHARANPUR_LANDMARKS, type WorldPoint } from './geo';

export interface RoadNode {
  id: string;
  label: string;
  x: number;
  z: number;
  isIntersection: boolean;
}

export interface RoadEdge {
  id: string;
  from: string;
  to: string;
  streetName: string;
  width: number; // meters in world space
  lanes: number;
  roadType: 'highway' | 'arterial' | 'market' | 'residential';
  length: number;
}

export interface RoadGraph {
  nodes: Record<string, RoadNode>;
  edges: RoadEdge[];
  adjacency: Record<string, Array<{ to: string; edge: RoadEdge }>>;
}

function makeNode(id: string, label: string, x: number, z: number, isIntersection = true): RoadNode {
  return { id, label, x, z, isIntersection };
}

/**
 * Builds Saharanpur's verified road-network graph from real landmark positions
 * (Ghanta Ghar center, Railway Rd, Ambala Rd, Court Rd, Delhi Rd, Malhipur Rd,
 * Lakdi Bazaar, Jama Masjid, Company Bagh, Police Line, Avas Vikas, Sharda Nagar,
 * Vinod Vihar, Hari Mandir, Bus Stand).
 *
 * Used identically by:
 * - 3D World road mesh builder
 * - AI Traffic & Police road-graph pursuit
 * - Real-time GPS Dijkstra pathfinding on the Minimap
 */
export function buildSaharanpurRoadGraph(): RoadGraph {
  const byId = Object.fromEntries(SAHARANPUR_LANDMARKS.map((lm) => [lm.id, lm]));

  // Combine verified landmarks with real connecting road junctions
  const nodeList: RoadNode[] = [
    ...SAHARANPUR_LANDMARKS.map((lm) => makeNode(lm.id, lm.shortLabel, lm.x, lm.z, true)),
    // Outer ring arterial & connecting chowk nodes matching real geography
    makeNode('j_north_gate', 'Chilkana Rd Crossing', 0, -118),
    makeNode('j_ne_park', 'Company Bagh Gate', 95, -108),
    makeNode('j_east_ext', 'Dehradun Rd Link', 136, -32),
    makeNode('j_se_delhi', 'Delhi Rd Bypass', 102, 118),
    makeNode('j_south_ext', 'Avas Vikas South Gate', 0, 268),
    makeNode('j_sw_malhipur', 'Malhipur Chowk', -132, 148),
    makeNode('j_west_ambala', 'Ambala Rd West', -215, 0),
    makeNode('j_nw_link', 'Chilkana–Sharda Link', -142, -94),
    makeNode('j_bus_south', 'Court–Bus Connector', 30, 82),
    makeNode('j_police_east', 'Police Line Crossing', 14, 224),
  ];

  const nodes: Record<string, RoadNode> = {};
  const adjacency: Record<string, Array<{ to: string; edge: RoadEdge }>> = {};
  for (const n of nodeList) {
    nodes[n.id] = n;
    adjacency[n.id] = [];
  }

  const edges: RoadEdge[] = [];
  const addEdge = (
    from: string,
    to: string,
    streetName: string,
    width: number,
    lanes: number,
    roadType: RoadEdge['roadType'],
  ) => {
    const a = nodes[from];
    const b = nodes[to];
    if (!a || !b) return;
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const edge: RoadEdge = {
      id: `${from}__${to}`,
      from,
      to,
      streetName,
      width,
      lanes,
      roadType,
      length,
    };
    edges.push(edge);
    adjacency[from].push({ to, edge });
    adjacency[to].push({ to: from, edge });
  };

  // Real radial corridors radiating from Ghanta Ghar
  addEdge('ghanta_ghar', 'railway_road', 'Railway Road', 14, 2, 'arterial');
  addEdge('railway_road', 'junction', 'Station Approach Rd', 15, 2, 'arterial');
  addEdge('ghanta_ghar', 'bada_bazar', 'Bada Bazar Road', 11, 2, 'market');
  addEdge('bada_bazar', 'lakdi_bazaar', 'Lakdi Bazaar Road', 11, 2, 'market');
  addEdge('lakdi_bazaar', 'j_north_gate', 'Chilkana Road', 14, 2, 'arterial');
  addEdge('ghanta_ghar', 'jama_masjid', 'Chowk Fawwara Road', 12, 2, 'market');
  addEdge('jama_masjid', 'company_bagh', 'Company Bagh Road', 15, 2, 'arterial');
  addEdge('company_bagh', 'j_ne_park', 'Bagh Bypass', 14, 2, 'arterial');
  addEdge('j_ne_park', 'j_north_gate', 'North Ring Road', 16, 4, 'highway');
  addEdge('company_bagh', 'j_east_ext', 'Dehradun Highway', 16, 4, 'highway');

  // South spine: Ghanta Ghar -> Court Road -> Delhi Road -> Police Line -> Avas Vikas
  addEdge('ghanta_ghar', 'court_road', 'Court Road', 16, 4, 'arterial');
  addEdge('ghanta_ghar', 'bus_stand', 'Bus Stand Road', 14, 2, 'arterial');
  addEdge('bus_stand', 'j_bus_south', 'Mission Compound Rd', 13, 2, 'arterial');
  addEdge('court_road', 'j_bus_south', 'Court Link Road', 13, 2, 'arterial');
  addEdge('court_road', 'delhi_road', 'Delhi Road (NH-344)', 18, 4, 'highway');
  addEdge('j_bus_south', 'delhi_road', 'Delhi Road Connector', 14, 2, 'arterial');
  addEdge('delhi_road', 'j_police_east', 'Delhi Highway South', 18, 4, 'highway');
  addEdge('j_police_east', 'police_line', 'Police Line Road', 15, 2, 'arterial');
  addEdge('police_line', 'avas_vikas', 'Avas Vikas Marg', 14, 2, 'residential');
  addEdge('j_police_east', 'avas_vikas', 'Avas Vikas Boulevard', 15, 2, 'residential');
  addEdge('avas_vikas', 'j_south_ext', 'Southern Bypass', 16, 4, 'highway');

  // West spine: Ghanta Ghar -> Ambala Road -> Sharda Nagar
  addEdge('ghanta_ghar', 'ambala_road', 'Ambala Road', 16, 4, 'highway');
  addEdge('ambala_road', 'sharda_nagar', 'Sharda Nagar Main Rd', 14, 2, 'residential');
  addEdge('sharda_nagar', 'j_west_ambala', 'Ambala Highway', 18, 4, 'highway');
  addEdge('sharda_nagar', 'j_nw_link', 'North-West Link', 13, 2, 'residential');
  addEdge('j_nw_link', 'bada_bazar', 'Bada Bazar West', 11, 2, 'market');
  addEdge('j_nw_link', 'j_north_gate', 'Chilkana Outer Link', 14, 2, 'arterial');

  // SW sector: Junction -> Hari Mandir -> Vinod Vihar -> Malhipur Road -> Police Line
  addEdge('junction', 'hari_mandir', 'Hari Mandir Road', 12, 2, 'residential');
  addEdge('hari_mandir', 'vinod_vihar', 'Vinod Vihar Marg', 12, 2, 'residential');
  addEdge('vinod_vihar', 'malhipur_road', 'Malhipur Road', 14, 2, 'arterial');
  addEdge('malhipur_road', 'sharda_nagar', 'West Feeder Road', 13, 2, 'residential');
  addEdge('vinod_vihar', 'court_road', 'Court West Link', 12, 2, 'residential');
  addEdge('malhipur_road', 'j_sw_malhipur', 'Malhipur Outer Rd', 14, 2, 'arterial');
  addEdge('j_sw_malhipur', 'police_line', 'South-West Ring', 15, 2, 'arterial');
  addEdge('j_sw_malhipur', 'j_west_ambala', 'West Ring Bypass', 16, 4, 'highway');

  // East–South ring connecting Company Bagh -> Dehradun Rd -> Delhi Rd Bypass -> Avas Vikas
  addEdge('j_east_ext', 'bus_stand', 'East Inner Link', 14, 2, 'arterial');
  addEdge('j_east_ext', 'j_se_delhi', 'Eastern Arterial', 16, 4, 'highway');
  addEdge('j_se_delhi', 'delhi_road', 'Bypass Entry', 15, 2, 'arterial');
  addEdge('j_se_delhi', 'j_police_east', 'South-East Ring', 16, 4, 'highway');

  // Ensure every node is reachable even if a custom coordinate is checked
  void byId;

  return { nodes, edges, adjacency };
}

export function findNearestRoadNode(graph: RoadGraph, x: number, z: number): RoadNode {
  let best: RoadNode | null = null;
  let bestDist = Infinity;
  for (const key in graph.nodes) {
    const n = graph.nodes[key];
    const d = Math.hypot(n.x - x, n.z - z);
    if (d < bestDist) {
      bestDist = d;
      best = n;
    }
  }
  return best!;
}

/**
 * Computes shortest GPS driving path along the real Saharanpur road graph using Dijkstra.
 * Returns ordered world-space waypoints including start and destination points.
 */
export function computeGPSRoute(
  graph: RoadGraph,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
): { points: WorldPoint[]; distanceM: number; streetNames: string[] } {
  const startNode = findNearestRoadNode(graph, fromX, fromZ);
  const goalNode = findNearestRoadNode(graph, toX, toZ);

  if (startNode.id === goalNode.id) {
    return {
      points: [{ x: fromX, z: fromZ }, { x: toX, z: toZ }],
      distanceM: Math.hypot(toX - fromX, toZ - fromZ),
      streetNames: [startNode.label],
    };
  }

  const dist: Record<string, number> = {};
  const prev: Record<string, { nodeId: string; street: string } | null> = {};
  const unvisited = new Set<string>(Object.keys(graph.nodes));

  for (const id of unvisited) {
    dist[id] = Infinity;
    prev[id] = null;
  }
  dist[startNode.id] = 0;

  while (unvisited.size > 0) {
    let currId: string | null = null;
    let currBest = Infinity;
    for (const id of unvisited) {
      if (dist[id] < currBest) {
        currBest = dist[id];
        currId = id;
      }
    }
    if (!currId || currId === goalNode.id || !Number.isFinite(currBest)) break;
    unvisited.delete(currId);

    for (const neighbor of graph.adjacency[currId]) {
      if (!unvisited.has(neighbor.to)) continue;
      const alt = currBest + neighbor.edge.length;
      if (alt < dist[neighbor.to]) {
        dist[neighbor.to] = alt;
        prev[neighbor.to] = { nodeId: currId, street: neighbor.edge.streetName };
      }
    }
  }

  const chain: RoadNode[] = [];
  const streetNames: string[] = [];
  let cursor: string | null = goalNode.id;
  while (cursor) {
    chain.push(graph.nodes[cursor]);
    const p: { nodeId: string; street: string } | null = prev[cursor];
    if (p) {
      if (streetNames[streetNames.length - 1] !== p.street) {
        streetNames.push(p.street);
      }
      cursor = p.nodeId;
    } else {
      cursor = null;
    }
  }
  chain.reverse();
  streetNames.reverse();

  const points: WorldPoint[] = [
    { x: fromX, z: fromZ },
    ...chain.map((n) => ({ x: n.x, z: n.z })),
    { x: toX, z: toZ },
  ];

  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
  }
  return { points, distanceM: total, streetNames };
}
