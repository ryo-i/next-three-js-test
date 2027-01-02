import React, { useState, useEffect, useRef } from 'react';
import styled from 'styled-components';
import * as THREE from 'three/src/Three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';


const MAX_RADIUS = 1;
const MAX_COUNT = 12;


// スタイル（CSS in JS）
const Figure = styled.figure`
  margin: 0;
  canvas {
    display: block;
    box-shadow: 0 0 15px 2px rgb(0 0 0 / 10%);
  }
`;

const Frame = styled.div`
  position: relative;
  .readout {
    position: absolute;
    top: 12px;
    left: 12px;
    padding: 8px 12px;
    background: rgba(255, 255, 255, 0.88);
    border-radius: 6px;
    font-family: monospace;
    font-size: 13px;
    line-height: 1.6;
    color: #222;
    pointer-events: none;
    .axis {
      color: #2b6cb0;
    }
    .rot {
      color: #2f855a;
    }
  }
  .controller {
    padding: 12px;
    background: #333;
    color: #fff;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
    .control {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 1;
      min-width: 220px;
      label {
        white-space: nowrap;
        font-size: 14px;
      }
      input[type='range'] {
        flex: 1;
      }
    }
  }
`;


// 3D 空間上の2点を結ぶ線分を作成する
const createSegment3D = (
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  color: number
): THREE.Line => {
  const geometry = new THREE.BufferGeometry();
  const vertices = new Float32Array([x1, y1, z1, x2, y2, z2]);
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  const material = new THREE.LineBasicMaterial({ color });
  return new THREE.Line(geometry, material);
};

// 線分の端点座標を更新する
const setSegment3D = (
  line: THREE.Line,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number
): void => {
  const position = line.geometry.getAttribute('position') as THREE.BufferAttribute;
  position.setXYZ(0, x1, y1, z1);
  position.setXYZ(1, x2, y2, z2);
  position.needsUpdate = true;
};

// XZ 平面に半径 1 の円周を作成する
const createCircleXZ = (color: number, y: number, segments = 128): THREE.LineLoop => {
  const positions = new Float32Array(segments * 3);
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    positions[i * 3] = Math.cos(t);
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(t);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({ color });
  return new THREE.LineLoop(geometry, material);
};

// 軸ラベル（X / Y / Z）のスプライトを作成する
const createLabelSprite = (text: string, color = '#333333'): THREE.Sprite => {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context) {
    context.font = 'bold 36px sans-serif';
    context.fillStyle = color;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 32, 32);
  }
  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.22, 0.22, 1);
  return sprite;
};


// コンポーネント
function Inner() {
  const [canvasSize, setCanvasSize] = useState(0);
  // 半径と個数（操作項目・初期値・範囲は三角関数＞応用 2 と共通）
  const [radius, setRadius] = useState(1);
  const [count, setCount] = useState(6);

  const figureElm = useRef<HTMLElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const updatePlacementRef = useRef<(r: number, n: number) => void>(() => {});

  // 画面幅に合わせてキャンバスサイズを決める（最大 900px）
  const changeCanvasSize = (canvasElmWidth: number) => {
    if (canvasElmWidth < 900) {
      setCanvasSize(canvasElmWidth);
    } else {
      setCanvasSize(900);
    }
  };

  // 初回表示とウィンドウリサイズ時にキャンバスサイズを更新する
  useEffect(() => {
    const handleResize = () => {
      if (!figureElm.current) return;
      changeCanvasSize(figureElm.current.clientWidth);
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  // キャンバスサイズ変更をレンダラーとカメラに反映する
  useEffect(() => {
    if (rendererRef.current && cameraRef.current && canvasSize > 0) {
      rendererRef.current.setSize(canvasSize, canvasSize);
      cameraRef.current.aspect = 1;
      cameraRef.current.updateProjectionMatrix();
    }
  }, [canvasSize]);

  // Three.js の初期化・描画ループ・後処理
  useEffect(() => {
    if (!figureElm.current) return;

    const initialSize = Math.min(figureElm.current.clientWidth || 900, 900);

    // シーンの作成
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeeeeee);

    // レンダラーの作成
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(initialSize, initialSize);
    rendererRef.current = renderer;

    if (figureElm.current.firstChild) {
      figureElm.current.removeChild(figureElm.current.firstChild);
    }
    figureElm.current.appendChild(renderer.domElement);

    // カメラの作成（XZ 平面の床と立体の向きが見える斜め視点）
    const fov = 35;
    const aspect = 1;
    const near = 0.1;
    const far = 100;
    const camera = new THREE.PerspectiveCamera(fov, aspect, near, far);
    camera.position.set(2.4, 2.7, 3.6);
    cameraRef.current = camera;

    // 視点操作（マウス・タッチで 3D 回転できる）
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0.05, 0);
    controls.update();

    // ライトの配置
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.65);
    scene.add(ambientLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.85);
    directionalLight.position.set(3, 5, 4);
    scene.add(directionalLight);

    // XZ 平面の床とグリッドを配置（ちらつき防止のため y をわずかに下げる）
    const floorGeo = new THREE.PlaneGeometry(3, 3);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xf7f7f7,
      roughness: 0.9,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.004;
    scene.add(floorMesh);

    const gridHelper = new THREE.GridHelper(3, 12, 0xb8b8b8, 0xd8d8d8);
    gridHelper.position.y = -0.002;
    scene.add(gridHelper);

    // X 軸・Z 軸（配置面）と短い Y 軸（rotation.y の回転軸）とラベルの配置
    const xAxis = createSegment3D(-1.25, 0.002, 0, 1.25, 0.002, 0, 0x888888);
    const zAxis = createSegment3D(0, 0.002, -1.25, 0, 0.002, 1.25, 0x888888);
    const yAxis = createSegment3D(0, 0, 0, 0, 0.65, 0, 0xaaaaaa);
    scene.add(xAxis, zAxis, yAxis);

    const xLabel = createLabelSprite('X');
    xLabel.position.set(1.38, 0.06, 0);
    const zLabel = createLabelSprite('Z');
    zLabel.position.set(0, 0.06, 1.38);
    const yLabel = createLabelSprite('Y', '#666666');
    yLabel.position.set(0, 0.78, 0);
    scene.add(xLabel, zLabel, yLabel);

    // 最大半径（基準）の円と、現在の半径の円を XZ 平面に配置
    const baseCircle = createCircleXZ(0xbbbbbb, 0.003);
    baseCircle.scale.set(MAX_RADIUS, 1, MAX_RADIUS);
    scene.add(baseCircle);

    const radiusCircle = createCircleXZ(0x555555, 0.004);
    scene.add(radiusCircle);

    // 中心点を配置
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: 0xa63744,
      roughness: 0.4,
      metalness: 0.1,
    });
    const noseMaterial = new THREE.MeshStandardMaterial({
      color: 0x2b6cb0,
      roughness: 0.35,
      metalness: 0.15,
    });
    const centerGeo = new THREE.SphereGeometry(0.045, 16, 16);
    const centerMesh = new THREE.Mesh(centerGeo, bodyMaterial);
    centerMesh.position.y = 0.02;
    scene.add(centerMesh);

    // 円周に置く立体（箱 + 正面 +X 方向の青い目印）を最大個数ぶん共有ジオメトリで用意する
    const boxWidth = 0.18;
    const boxHeight = 0.22;
    const boxDepth = 0.14;
    const boxGeo = new THREE.BoxGeometry(boxWidth, boxHeight, boxDepth);
    const noseGeo = new THREE.BoxGeometry(0.07, 0.07, 0.06);

    const items: THREE.Group[] = [];
    const radialLines: THREE.Line[] = [];

    for (let i = 0; i < MAX_COUNT; i++) {
      const group = new THREE.Group();

      const bodyMesh = new THREE.Mesh(boxGeo, bodyMaterial);
      bodyMesh.position.y = boxHeight / 2;
      group.add(bodyMesh);

      // ローカル +X 側に付けた目印で rotation.y の向きを分かりやすくする
      const noseMesh = new THREE.Mesh(noseGeo, noseMaterial);
      noseMesh.position.set(boxWidth / 2 + 0.035, boxHeight / 2, 0);
      group.add(noseMesh);

      scene.add(group);
      items.push(group);

      // 中心から各立体への放射線
      const radialLine = createSegment3D(0, 0.005, 0, 1, 0.005, 0, 0x999999);
      scene.add(radialLine);
      radialLines.push(radialLine);
    }

    // 隣接する立体同士を結ぶ多角形の線（count > 1 のとき表示）
    const polygonPositions = new Float32Array(MAX_COUNT * 3);
    const polygonGeo = new THREE.BufferGeometry();
    polygonGeo.setAttribute('position', new THREE.BufferAttribute(polygonPositions, 3));
    const polygonMat = new THREE.LineBasicMaterial({ color: 0x666666 });
    const polygonLine = new THREE.LineLoop(polygonGeo, polygonMat);
    scene.add(polygonLine);

    // 半径と個数から XZ 平面上の配置と rotation.y を更新する
    const updatePlacement = (r: number, n: number) => {
      radiusCircle.scale.set(r, 1, r);

      const posAttr = polygonGeo.getAttribute('position') as THREE.BufferAttribute;

      for (let i = 0; i < MAX_COUNT; i++) {
        const group = items[i];
        const radialLine = radialLines[i];

        if (i < n) {
          // 角度の等分とラジアン変換・cos / sin の算出（三角関数＞応用 2 と共通）
          const angle = (360 / n) * i;
          const rad = angle * (Math.PI / 180);
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);

          // 3D の床（XZ 平面）に配置する：x = r * cos θ, z = r * sin θ
          const x = cos * r;
          const z = sin * r;

          group.visible = true;
          group.position.set(x, 0, z);
          // 上から見たとき XZ の θ は時計回りに増える一方、rotation.y は反時計回りが正のため -rad を渡して正面 +X を外向きに揃える
          group.rotation.y = -rad;

          radialLine.visible = true;
          setSegment3D(radialLine, 0, 0.005, 0, x, 0.005, z);

          posAttr.setXYZ(i, x, 0.006, z);
        } else {
          group.visible = false;
          radialLine.visible = false;
        }
      }

      polygonLine.visible = n > 1;
      polygonGeo.setDrawRange(0, n);
      posAttr.needsUpdate = true;
    };

    updatePlacementRef.current = updatePlacement;
    updatePlacement(radius, count);

    let frameId = 0;

    // アニメーションループ（OrbitControls の慣性反映と描画）
    const animate = () => {
      controls.update();
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
    };

    frameId = requestAnimationFrame(animate);

    // アンマウント時にアニメーション停止とリソース解放を行う
    return () => {
      cancelAnimationFrame(frameId);
      updatePlacementRef.current = () => {};
      controls.dispose();
      renderer.dispose();
      rendererRef.current = null;
      cameraRef.current = null;

      floorGeo.dispose();
      floorMat.dispose();
      gridHelper.geometry.dispose();
      (Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material]).forEach((m) => m.dispose());
      [xAxis, zAxis, yAxis, baseCircle, radiusCircle, polygonLine, ...radialLines].forEach((line) => {
        line.geometry.dispose();
        (line.material as THREE.Material).dispose();
      });
      [xLabel, zLabel, yLabel].forEach((sprite) => {
        const mat = sprite.material as THREE.SpriteMaterial;
        if (mat.map) mat.map.dispose();
        mat.dispose();
      });
      centerGeo.dispose();
      boxGeo.dispose();
      noseGeo.dispose();
      bodyMaterial.dispose();
      noseMaterial.dispose();

      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    };
  }, []);

  // 半径または個数が変わったら配置を更新する
  useEffect(() => {
    updatePlacementRef.current(radius, count);
  }, [radius, count]);

  const stepAngle = 360 / count;

  // 描画内容（半径と個数の操作は三角関数＞応用 2 と共通）
  return (
    <Frame className="frame">
      <Figure ref={figureElm}></Figure>
      <div className="readout">
        <div className="axis">XZ 平面: x = r cos θ, z = r sin θ</div>
        <div>r: {radius.toFixed(2)} / n: {count}（間隔: {stepAngle.toFixed(1)}°）</div>
        <div className="rot">rotation.y: -θ（正面 +X 青が外向き）</div>
      </div>
      <div className="controller">
        <div className="control">
          <label htmlFor="radius">半径: {radius.toFixed(2)}</label>
          <input
            id="radius"
            type="range"
            min="0.2"
            max="1"
            step="0.05"
            value={radius}
            onChange={(e) => setRadius(Number(e.target.value))}
          />
        </div>
        <div className="control">
          <label htmlFor="count">個数: {count}</label>
          <input
            id="count"
            type="range"
            min="1"
            max={MAX_COUNT}
            step="1"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </div>
      </div>
    </Frame>
  );
}

export default Inner;
