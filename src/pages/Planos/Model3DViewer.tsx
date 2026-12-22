import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { IfcAPI } from "web-ifc";
import {
  Box,
  Compass,
  Eye,
  EyeOff,
  Footprints,
  Info,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Move3d,
  Ruler,
  Scissors,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { Modelo3DItem } from "./planosTypes";

type ModelNode = {
  id: string;
  label: string;
  category: string;
  visible: boolean;
  meshCount: number;
  meshes: THREE.Mesh[];
};

type SelectedInfo = {
  name: string;
  category: string;
  expressId?: number;
  properties: Array<{ key: string; value: string }>;
};

type Model3DViewerProps = {
  model: Modelo3DItem;
  onClose?: () => void;
};

type NavMode = "orbit" | "first_person" | "measure";

function fitCameraToObject(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  object: THREE.Object3D,
) {
  const box = new THREE.Box3().setFromObject(object);
  if (box.isEmpty()) return new THREE.Vector3(0, 0, 0);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 1);
  const fov = (camera.fov * Math.PI) / 180;
  const dist = (maxDim / (2 * Math.tan(fov / 2))) * 1.5;

  camera.position.set(center.x + dist * 0.75, center.y + dist * 0.55, center.z + dist * 0.75);
  camera.near = Math.max(0.05, maxDim / 500);
  camera.far = Math.max(500, maxDim * 25);
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
  return center;
}

export default function Model3DViewer({ model, onClose }: Model3DViewerProps) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rootGroupRef = useRef<THREE.Group | null>(null);
  const centerRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const boundsRef = useRef<THREE.Box3>(new THREE.Box3());
  const origPositionsRef = useRef<Map<THREE.Mesh, THREE.Vector3>>(new Map());
  const measureGroupRef = useRef<THREE.Group | null>(null);
  const measurePointsRef = useRef<THREE.Vector3[]>([]);
  const clipPlanesRef = useRef<{ x: THREE.Plane; y: THREE.Plane; z: THREE.Plane }>({
    x: new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1000),
    y: new THREE.Plane(new THREE.Vector3(0, -1, 0), 1000),
    z: new THREE.Plane(new THREE.Vector3(0, 0, -1), 1000),
  });
  const ifcApiRef = useRef<{ api: IfcAPI; modelId: number } | null>(null);
  const navModeRef = useRef<NavMode>("orbit");
  const keysPressedRef = useRef<Set<string>>(new Set());

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nodes, setNodes] = useState<ModelNode[]>([]);
  const [showBrowser, setShowBrowser] = useState(true);
  const [showProperties, setShowProperties] = useState(false);
  const [selectedInfo, setSelectedInfo] = useState<SelectedInfo | null>(null);
  const [navMode, setNavMode] = useState<NavMode>("orbit");
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [measureDistance, setMeasureDistance] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [clipEnabled, setClipEnabled] = useState({ x: false, y: false, z: false });
  const [clipPercent, setClipPercent] = useState({ x: 100, y: 100, z: 100 });

  useEffect(() => {
    navModeRef.current = navMode;
    if (navMode !== "measure") {
      measurePointsRef.current = [];
      setMeasureDistance(null);
      if (measureGroupRef.current) {
        while (measureGroupRef.current.children.length > 0) {
          measureGroupRef.current.remove(measureGroupRef.current.children[0]);
        }
      }
    }
  }, [navMode]);

  // Apply explode slider
  useEffect(() => {
    const group = rootGroupRef.current;
    if (!group) return;
    const center = centerRef.current;
    const size = boundsRef.current.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z, 1) * 0.45;
    for (const [mesh, orig] of origPositionsRef.current.entries()) {
      const worldCenter = new THREE.Vector3();
      mesh.geometry.computeBoundingBox();
      if (mesh.geometry.boundingBox) {
        mesh.geometry.boundingBox.getCenter(worldCenter);
        worldCenter.applyMatrix4(mesh.matrixWorld);
      } else {
        worldCenter.copy(orig);
      }
      const dir = orig.clone().sub(center);
      if (dir.lengthSq() < 0.0001) {
        dir.set(
          ((mesh.id % 5) - 2) * 0.5,
          (((mesh.id * 3) % 5) - 2) * 0.5,
          (((mesh.id * 7) % 5) - 2) * 0.5,
        );
      }
      dir.normalize();
      mesh.position.copy(orig).addScaledVector(dir, (explodeFactor / 100) * radius);
    }
  }, [explodeFactor]);

  // Apply clipping planes
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const box = boundsRef.current;
    if (box.isEmpty()) {
      renderer.clippingPlanes = [];
      return;
    }
    const active: THREE.Plane[] = [];
    if (clipEnabled.x) {
      const x = THREE.MathUtils.lerp(box.min.x, box.max.x, clipPercent.x / 100);
      clipPlanesRef.current.x.set(new THREE.Vector3(-1, 0, 0), x);
      active.push(clipPlanesRef.current.x);
    }
    if (clipEnabled.y) {
      const y = THREE.MathUtils.lerp(box.min.y, box.max.y, clipPercent.y / 100);
      clipPlanesRef.current.y.set(new THREE.Vector3(0, -1, 0), y);
      active.push(clipPlanesRef.current.y);
    }
    if (clipEnabled.z) {
      const z = THREE.MathUtils.lerp(box.min.z, box.max.z, clipPercent.z / 100);
      clipPlanesRef.current.z.set(new THREE.Vector3(0, 0, -1), z);
      active.push(clipPlanesRef.current.z);
    }
    renderer.clippingPlanes = active;
  }, [clipEnabled, clipPercent]);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Main Three.js scene lifecycle
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !model.url) {
      setError("La URL del modelo no está disponible.");
      setLoading(false);
      return;
    }

    let disposed = false;
    setLoading(true);
    setError(null);
    setNodes([]);
    setSelectedInfo(null);
    setExplodeFactor(0);
    origPositionsRef.current.clear();

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf4f4f2);

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 2000);
    camera.position.set(16, 12, 16);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.localClippingEnabled = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controlsRef.current = controls;

    // Lighting
    const hemiLight = new THREE.HemisphereLight(0xfefefe, 0x999994, 0.9);
    scene.add(hemiLight);
    const dirLight = new THREE.DirectionalLight(0xfffdf8, 1.05);
    dirLight.position.set(30, 50, 25);
    scene.add(dirLight);
    const fillLight = new THREE.DirectionalLight(0xeef3ff, 0.45);
    fillLight.position.set(-25, 20, -25);
    scene.add(fillLight);

    const grid = new THREE.GridHelper(60, 60, 0xc8c8c2, 0xe2e2dc);
    scene.add(grid);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);
    rootGroupRef.current = rootGroup;

    const measureGroup = new THREE.Group();
    scene.add(measureGroup);
    measureGroupRef.current = measureGroup;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let lastHighlighted: { mesh: THREE.Mesh; prevColor?: THREE.Color } | null = null;

    const clearHighlight = () => {
      if (lastHighlighted && lastHighlighted.prevColor) {
        const mat = lastHighlighted.mesh.material;
        if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshPhongMaterial) {
          mat.color.copy(lastHighlighted.prevColor);
        }
      }
      lastHighlighted = null;
    };

    const onPointerClick = async (event: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);

      const hits = raycaster.intersectObjects(rootGroup.children, true).filter((h) => h.object.visible);
      if (hits.length === 0) return;

      const hit = hits[0];
      if (navModeRef.current === "measure") {
        const pt = hit.point.clone();
        const pts = measurePointsRef.current;
        if (pts.length >= 2) {
          pts.length = 0;
          while (measureGroup.children.length > 0) measureGroup.remove(measureGroup.children[0]);
        }
        pts.push(pt);
        const marker = new THREE.Mesh(
          new THREE.SphereGeometry(0.18, 16, 16),
          new THREE.MeshBasicMaterial({ color: 0xdc2626 }),
        );
        marker.position.copy(pt);
        measureGroup.add(marker);

        if (pts.length === 2) {
          const lineGeo = new THREE.BufferGeometry().setFromPoints([pts[0], pts[1]]);
          const lineMat = new THREE.LineBasicMaterial({ color: 0xdc2626 });
          measureGroup.add(new THREE.Line(lineGeo, lineMat));
          setMeasureDistance(pts[0].distanceTo(pts[1]));
        } else {
          setMeasureDistance(null);
        }
        return;
      }

      if (hit.object instanceof THREE.Mesh) {
        clearHighlight();
        const mesh = hit.object;
        if (mesh.material instanceof THREE.MeshStandardMaterial || mesh.material instanceof THREE.MeshPhongMaterial) {
          lastHighlighted = { mesh, prevColor: mesh.material.color.clone() };
          mesh.material.color.set(0x2563eb);
        }

        const props: Array<{ key: string; value: string }> = [
          { key: "Nombre", value: mesh.name || "Elemento sin nombre" },
          { key: "Categoría", value: String(mesh.userData.category || "Modelo") },
          { key: "Vértices", value: String(mesh.geometry.attributes.position?.count ?? 0) },
        ];

        const expressId = mesh.userData.expressID as number | undefined;
        if (expressId && ifcApiRef.current) {
          try {
            const { api, modelId } = ifcApiRef.current;
            const line = api.GetLine(modelId, expressId) as Record<string, unknown>;
            if (line?.GlobalId && typeof line.GlobalId === "object" && "value" in line.GlobalId) {
              props.push({ key: "GlobalId", value: String((line.GlobalId as { value: unknown }).value) });
            }
            if (line?.ObjectType && typeof line.ObjectType === "object" && "value" in line.ObjectType) {
              props.push({ key: "Tipo", value: String((line.ObjectType as { value: unknown }).value) });
            }
            if (line?.Name && typeof line.Name === "object" && "value" in line.Name) {
              props.push({ key: "Nombre IFC", value: String((line.Name as { value: unknown }).value) });
            }
          } catch {
            // Keep basic mesh properties if IFC metadata lookup fails
          }
        }

        setSelectedInfo({
          name: mesh.name || (expressId ? `Elemento #${expressId}` : "Elemento"),
          category: String(mesh.userData.category || "Geometría"),
          expressId,
          properties: props,
        });
        setShowProperties(true);
      }
    };
    renderer.domElement.addEventListener("dblclick", (e) => {
      void onPointerClick(e);
    });
    renderer.domElement.addEventListener("click", (e) => {
      if (navModeRef.current === "measure") void onPointerClick(e);
    });

    const onKeyDown = (e: KeyboardEvent) => keysPressedRef.current.add(e.key.toLowerCase());
    const onKeyUp = (e: KeyboardEvent) => keysPressedRef.current.delete(e.key.toLowerCase());
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    const registerMeshes = (object: THREE.Object3D) => {
      const buckets = new Map<string, THREE.Mesh[]>();
      object.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (child.material && !(Array.isArray(child.material))) {
            child.material = child.material.clone();
          }
          origPositionsRef.current.set(child, child.position.clone());
          const category = String(child.userData.category || child.parent?.name || child.name || "Estructura");
          const key = category.trim() || "Estructura";
          child.userData.category = key;
          const list = buckets.get(key) || [];
          list.push(child);
          buckets.set(key, list);
        }
      });
      const builtNodes: ModelNode[] = Array.from(buckets.entries())
        .map(([label, meshes], idx) => ({
          id: `${idx}-${label}`,
          label,
          category: label,
          visible: true,
          meshCount: meshes.length,
          meshes,
        }))
        .sort((a, b) => b.meshCount - a.meshCount);
      setNodes(builtNodes);
    };

    const loadModel = async () => {
      try {
        const format = model.formato.toLowerCase();
        if (format === "glb" || format === "gltf") {
          const loader = new GLTFLoader();
          const gltf = await loader.loadAsync(model.url!);
          if (disposed) return;
          rootGroup.add(gltf.scene);
        } else if (format === "obj") {
          const loader = new OBJLoader();
          const obj = await loader.loadAsync(model.url!);
          if (disposed) return;
          obj.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              child.material = new THREE.MeshStandardMaterial({
                color: 0xc2c2bc,
                roughness: 0.72,
                metalness: 0.1,
                side: THREE.DoubleSide,
              });
            }
          });
          rootGroup.add(obj);
        } else if (format === "ifc") {
          const ifcApi = new IfcAPI();
          ifcApi.SetWasmPath("/wasm/");
          await ifcApi.Init();
          const response = await fetch(model.url!);
          if (!response.ok) throw new Error("No fue posible descargar el archivo IFC");
          const buffer = await response.arrayBuffer();
          if (disposed) return;
          const modelId = ifcApi.OpenModel(new Uint8Array(buffer));
          ifcApiRef.current = { api: ifcApi, modelId };

          ifcApi.StreamAllMeshes(modelId, (flatMesh) => {
            const placedGeometries = flatMesh.geometries;
            for (let i = 0; i < placedGeometries.size(); i += 1) {
              const placed = placedGeometries.get(i);
              const ifcGeo = ifcApi.GetGeometry(modelId, placed.geometryExpressID);
              const verts = ifcApi.GetVertexArray(
                ifcGeo.GetVertexData(),
                ifcGeo.GetVertexDataSize(),
              );
              const indices = ifcApi.GetIndexArray(
                ifcGeo.GetIndexData(),
                ifcGeo.GetIndexDataSize(),
              );
              if (verts.length === 0 || indices.length === 0) {
                ifcGeo.delete();
                continue;
              }
              const geometry = new THREE.BufferGeometry();
              const posAttr = new Float32Array((verts.length / 6) * 3);
              const normAttr = new Float32Array((verts.length / 6) * 3);
              for (let vIdx = 0; vIdx < verts.length; vIdx += 6) {
                const outIdx = (vIdx / 6) * 3;
                posAttr[outIdx] = verts[vIdx];
                posAttr[outIdx + 1] = verts[vIdx + 1];
                posAttr[outIdx + 2] = verts[vIdx + 2];
                normAttr[outIdx] = verts[vIdx + 3];
                normAttr[outIdx + 1] = verts[vIdx + 4];
                normAttr[outIdx + 2] = verts[vIdx + 5];
              }
              geometry.setAttribute("position", new THREE.BufferAttribute(posAttr, 3));
              geometry.setAttribute("normal", new THREE.BufferAttribute(normAttr, 3));
              geometry.setIndex(new THREE.BufferAttribute(indices, 1));

              const color = new THREE.Color(placed.color.x, placed.color.y, placed.color.z);
              const material = new THREE.MeshStandardMaterial({
                color,
                opacity: placed.color.w,
                transparent: placed.color.w < 0.99,
                roughness: 0.65,
                metalness: 0.08,
                side: THREE.DoubleSide,
              });
              const mesh = new THREE.Mesh(geometry, material);
              const matrix = new THREE.Matrix4().fromArray(placed.flatTransformation);
              mesh.applyMatrix4(matrix);
              mesh.userData.expressID = flatMesh.expressID;
              mesh.userData.category = "Elemento IFC";
              mesh.name = `IFC #${flatMesh.expressID}`;
              try {
                const line = ifcApi.GetLine(modelId, flatMesh.expressID) as Record<string, unknown>;
                if (typeof line?.type === "number") {
                  mesh.userData.category = `IFC Type ${line.type}`;
                }
              } catch {
                // Keep generic category
              }
              rootGroup.add(mesh);
              ifcGeo.delete();
            }
          });
        } else {
          throw new Error(`Formato .${format} no soportado en el visor nativo.`);
        }

        if (disposed) return;
        registerMeshes(rootGroup);
        boundsRef.current.setFromObject(rootGroup);
        centerRef.current = fitCameraToObject(camera, controls, rootGroup);
        if (!boundsRef.current.isEmpty()) {
          const box = boundsRef.current;
          grid.position.y = box.min.y;
        }
        setLoading(false);
      } catch (err) {
        if (!disposed) {
          setError(err instanceof Error ? err.message : "No fue posible cargar el modelo 3D.");
          setLoading(false);
        }
      }
    };

    void loadModel();

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(entry.contentRect.width, 1);
      const h = Math.max(entry.contentRect.height, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (navModeRef.current === "first_person") {
        const speed = 0.25;
        const forward = new THREE.Vector3();
        camera.getWorldDirection(forward);
        forward.y = 0;
        forward.normalize();
        const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
        if (keysPressedRef.current.has("w") || keysPressedRef.current.has("arrowup")) {
          camera.position.addScaledVector(forward, speed);
          controls.target.addScaledVector(forward, speed);
        }
        if (keysPressedRef.current.has("s") || keysPressedRef.current.has("arrowdown")) {
          camera.position.addScaledVector(forward, -speed);
          controls.target.addScaledVector(forward, -speed);
        }
        if (keysPressedRef.current.has("a") || keysPressedRef.current.has("arrowleft")) {
          camera.position.addScaledVector(right, -speed);
          controls.target.addScaledVector(right, -speed);
        }
        if (keysPressedRef.current.has("d") || keysPressedRef.current.has("arrowright")) {
          camera.position.addScaledVector(right, speed);
          controls.target.addScaledVector(right, speed);
        }
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      controls.dispose();
      clearHighlight();
      if (ifcApiRef.current) {
        try {
          ifcApiRef.current.api.CloseModel(ifcApiRef.current.modelId);
        } catch {
          // Ignore close error
        }
        ifcApiRef.current = null;
      }
      renderer.dispose();
    };
  }, [model.formato, model.url]);

  const toggleNodeVisibility = (nodeId: string) => {
    setNodes((prev) =>
      prev.map((node) => {
        if (node.id !== nodeId) return node;
        const nextVisible = !node.visible;
        for (const mesh of node.meshes) mesh.visible = nextVisible;
        return { ...node, visible: nextVisible };
      }),
    );
  };

  const isolateNode = (nodeId: string) => {
    setNodes((prev) =>
      prev.map((node) => {
        const nextVisible = node.id === nodeId;
        for (const mesh of node.meshes) mesh.visible = nextVisible;
        return { ...node, visible: nextVisible };
      }),
    );
  };

  const showAllNodes = () => {
    setNodes((prev) =>
      prev.map((node) => {
        for (const mesh of node.meshes) mesh.visible = true;
        return { ...node, visible: true };
      }),
    );
  };

  const handleFitView = () => {
    if (cameraRef.current && controlsRef.current && rootGroupRef.current) {
      fitCameraToObject(cameraRef.current, controlsRef.current, rootGroupRef.current);
    }
  };

  const handleToggleFullscreen = () => {
    if (!wrapperRef.current) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void wrapperRef.current.requestFullscreen?.();
    }
  };

  const hiddenCount = useMemo(() => nodes.filter((n) => !n.visible).length, [nodes]);

  return (
    <div ref={wrapperRef} className="relative flex h-[max(30rem,calc(100dvh-13rem))] flex-col overflow-hidden rounded-sm border border-border bg-card">
      {/* Top header / floating toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Box className="h-4 w-4 shrink-0 text-subtle-foreground" aria-hidden="true" />
          <p className="truncate text-sm font-medium text-foreground">{model.nombre}</p>
          <span className="rounded-sm border border-border bg-muted/50 px-1.5 py-0.5 text-[10px] uppercase text-subtle-foreground">
            .{model.formato}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => setNavMode("orbit")} className={cn("h-8 gap-1.5 rounded-sm px-2 text-xs", navMode === "orbit" && "bg-muted font-medium text-foreground")} title="Orbitar">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" /><span className="hidden md:inline">Orbitar</span>
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setNavMode("first_person")} className={cn("h-8 gap-1.5 rounded-sm px-2 text-xs", navMode === "first_person" && "bg-muted font-medium text-foreground")} title="Primera persona (WASD)">
            <Footprints className="h-3.5 w-3.5" aria-hidden="true" /><span className="hidden md:inline">Recorrido</span>
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setNavMode("measure")} className={cn("h-8 gap-1.5 rounded-sm px-2 text-xs", navMode === "measure" && "bg-muted font-medium text-foreground")} title="Medir distancia 3D">
            <Ruler className="h-3.5 w-3.5" aria-hidden="true" /><span className="hidden md:inline">Medir</span>
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={handleFitView} className="h-8 gap-1 rounded-sm px-2 text-xs" title="Ajustar vista">
            <Move3d className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>

          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="sm" className={cn("h-8 gap-1 rounded-sm px-2 text-xs", (clipEnabled.x || clipEnabled.y || clipEnabled.z) && "bg-muted text-foreground")} title="Planos de corte">
                <Scissors className="h-3.5 w-3.5" aria-hidden="true" /><span className="hidden md:inline">Cortes</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 space-y-3 rounded-sm p-3 text-xs">
              <p className="font-medium text-foreground">Cortes de sección</p>
              {(["x", "y", "z"] as const).map((axis) => (
                <div key={axis} className="space-y-1">
                  <label className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 uppercase text-foreground">
                      <input
                        type="checkbox"
                        checked={clipEnabled[axis]}
                        onChange={(e) => setClipEnabled((prev) => ({ ...prev, [axis]: e.target.checked }))}
                      />
                      Eje {axis}
                    </span>
                    <span className="tabular-nums text-subtle-foreground">{clipPercent[axis]}%</span>
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={clipPercent[axis]}
                    disabled={!clipEnabled[axis]}
                    onChange={(e) => setClipPercent((prev) => ({ ...prev, [axis]: Number(e.target.value) }))}
                    className="h-1.5 w-full accent-foreground"
                  />
                </div>
              ))}
              <div className="space-y-1 border-t border-border pt-2">
                <div className="flex items-center justify-between">
                  <span className="text-foreground">Explotar modelo</span>
                  <span className="tabular-nums text-subtle-foreground">{explodeFactor}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={explodeFactor}
                  onChange={(e) => setExplodeFactor(Number(e.target.value))}
                  className="h-1.5 w-full accent-foreground"
                />
              </div>
            </PopoverContent>
          </Popover>

          <Button type="button" variant="ghost" size="sm" onClick={() => setShowBrowser((v) => !v)} className={cn("h-8 gap-1 rounded-sm px-2 text-xs", showBrowser && "bg-muted text-foreground")} title="Árbol del modelo">
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setShowProperties((v) => !v)} className={cn("h-8 gap-1 rounded-sm px-2 text-xs", showProperties && "bg-muted text-foreground")} title="Propiedades">
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="icon" onClick={handleToggleFullscreen} className="h-8 w-8 rounded-sm" title="Pantalla completa">
            {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </Button>
          {onClose && (
            <Button type="button" variant="outline" size="icon" onClick={onClose} className="h-8 w-8 rounded-sm shadow-none" title="Cerrar visor 3D">
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Viewport + side panels */}
      <div className="relative flex min-h-0 flex-1">
        {showBrowser && (
          <aside className="hidden w-60 shrink-0 flex-col border-r border-border bg-card md:flex">
            <div className="flex items-center justify-between border-b border-border px-3 py-2 text-xs">
              <span className="font-medium text-foreground">Elementos ({nodes.length})</span>
              {hiddenCount > 0 && (
                <button type="button" onClick={showAllNodes} className="text-[11px] text-subtle-foreground hover:text-foreground hover:underline">
                  Mostrar todo
                </button>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-1">
              {nodes.length === 0 ? (
                <p className="p-2 text-xs text-muted-foreground">Sin elementos listados.</p>
              ) : (
                nodes.map((node) => (
                  <div key={node.id} className="flex items-center gap-1.5 rounded-sm px-2 py-1.5 text-xs hover:bg-muted/60">
                    <button
                      type="button"
                      onClick={() => toggleNodeVisibility(node.id)}
                      className="text-subtle-foreground hover:text-foreground"
                      title={node.visible ? "Ocultar" : "Mostrar"}
                    >
                      {node.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5 opacity-50" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => isolateNode(node.id)}
                      className={cn("min-w-0 flex-1 truncate text-left", node.visible ? "text-foreground" : "text-muted-foreground line-through")}
                      title={`Clic para aislar ${node.label}`}
                    >
                      {node.label}
                    </button>
                    <span className="shrink-0 text-[10px] text-subtle-foreground">{node.meshCount}</span>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}

        <div className="relative min-w-0 flex-1">
          <div ref={containerRef} className="h-full w-full" />

          {navMode === "first_person" && (
            <div className="pointer-events-none absolute left-3 top-3 rounded-sm border border-border bg-card/90 px-2.5 py-1 text-[11px] text-foreground">
              Modo recorrido: usa <strong>W A S D</strong> o flechas para desplazarte y arrastra para mirar.
            </div>
          )}

          {navMode === "measure" && (
            <div className="pointer-events-none absolute left-3 top-3 rounded-sm border border-border bg-card/95 px-3 py-1.5 text-xs text-foreground">
              {measureDistance !== null ? (
                <>Distancia medida: <strong className="tabular-nums">{measureDistance.toFixed(2)} m</strong> · Clic para nueva medición</>
              ) : (
                "Haz clic en 2 puntos del modelo para medir distancia"
              )}
            </div>
          )}

          {!loading && !error && (
            <div className="pointer-events-none absolute bottom-3 left-3 rounded-sm border border-border bg-card/85 px-2.5 py-1 text-[11px] text-subtle-foreground">
              Doble clic en un elemento para ver sus propiedades
            </div>
          )}

          {loading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-card/85">
              <Loader2 className="h-8 w-8 animate-spin text-subtle-foreground" />
              <p className="text-xs text-muted-foreground">Cargando modelo .{model.formato.toUpperCase()}…</p>
            </div>
          )}

          {error && (
            <div className="absolute inset-0 flex items-center justify-center bg-card p-6 text-center text-sm text-subtle-foreground">
              {error}
            </div>
          )}
        </div>

        {showProperties && (
          <aside className="hidden w-64 shrink-0 flex-col border-l border-border bg-card lg:flex">
            <div className="flex items-center justify-between border-b border-border px-3 py-2 text-xs">
              <span className="font-medium text-foreground">Propiedades</span>
              <button type="button" onClick={() => setShowProperties(false)} className="text-subtle-foreground hover:text-foreground">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3 text-xs">
              {selectedInfo ? (
                <dl className="space-y-2.5">
                  {selectedInfo.properties.map((prop) => (
                    <div key={prop.key}>
                      <dt className="text-[11px] text-muted-foreground">{prop.key}</dt>
                      <dd className="break-words font-medium text-foreground">{prop.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-muted-foreground">Haz doble clic en cualquier elemento del modelo para inspeccionar sus propiedades.</p>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
