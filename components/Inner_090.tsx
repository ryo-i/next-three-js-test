import React, { useState, useEffect, useRef } from 'react';
import styled from 'styled-components';
import * as THREE from 'three/src/Three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';


const INITIAL_ANGLE = 30;
const INITIAL_SPEED = 50;
const FLOOR_SIZE = 3;
const FLOOR_HALF = FLOOR_SIZE / 2;
const BOX_MARGIN = 0.16;
const MOVE_LIMIT = FLOOR_HALF - BOX_MARGIN;
// 三角関数＞応用 3（500px キャンバス・半径 250px）と同じ時間で端に着く縮尺（1.5 / 250）
const SPEED_SCALE = FLOOR_HALF / 250;
const VECTOR_SCALE = 0.01;
const VECTOR_Y = 0.018;
const TRAIL_Y = 0.009;
const MAX_TRAIL_POINTS = 1024;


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
    .vec {
      color: #a63744;
    }
    .comp-x {
      color: #2b6cb0;
    }
    .comp-z {
      color: #2f855a;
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
    .buttons {
      display: flex;
      align-items: center;
      gap: 8px;
      button {
        padding: 6px 14px;
        font-size: 14px;
        cursor: pointer;
        &:disabled {
          cursor: not-allowed;
          opacity: 0.5;
        }
      }
    }
    .control {
      display: flex;
      align-items: center;
      gap: 8px;
      flex: 1;
      min-width: 200px;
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

// XZ 平面の外枠（停止境界）を作成する
const createBoundaryLoop = (halfSize: number, y: number, color: number): THREE.LineLoop => {
  const vertices = new Float32Array([
    -halfSize, y, -halfSize,
    halfSize, y, -halfSize,
    halfSize, y, halfSize,
    -halfSize, y, halfSize,
  ]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  const material = new THREE.LineBasicMaterial({ color });
  return new THREE.LineLoop(geometry, material);
};


// コンポーネント
function Inner() {
  const [canvasSize, setCanvasSize] = useState(0);
  // 再生状態・角度・速さ（操作項目・初期値・範囲は三角関数＞応用 3 と共通）
  const [playing, setPlaying] = useState(false);
  const [angle, setAngle] = useState(INITIAL_ANGLE);
  const [speed, setSpeed] = useState(INITIAL_SPEED);

  const figureElm = useRef<HTMLElement>(null);
  const posReadoutRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  const angleRef = useRef(INITIAL_ANGLE);
  const speedRef = useRef(INITIAL_SPEED);
  const playingRef = useRef(false);
  const haltedRef = useRef(false);
  const resetHandlerRef = useRef<() => void>(() => {});
  const syncVisualRef = useRef<() => void>(() => {});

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

  // React の操作状態をアニメーションループ側の ref に同期する
  useEffect(() => {
    angleRef.current = angle;
    speedRef.current = speed;
    syncVisualRef.current();
  }, [angle, speed]);

  useEffect(() => {
    playingRef.current = playing;
    if (!playing) {
      haltedRef.current = false;
    }
  }, [playing]);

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

    // カメラの作成（XZ 平面の床・奥行き・移動ベクトルが見える斜め視点）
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

    // XZ 平面の床とグリッド・外枠を配置（ちらつき防止のため y をわずかに下げる）
    const floorGeo = new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE);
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

    const gridHelper = new THREE.GridHelper(FLOOR_SIZE, 12, 0xb8b8b8, 0xd8d8d8);
    gridHelper.position.y = -0.002;
    scene.add(gridHelper);

    const boundaryLine = createBoundaryLoop(FLOOR_HALF, 0.001, 0x888888);
    scene.add(boundaryLine);

    // X 軸・Z 軸（移動面）と短い Y 軸（高さ・回転軸の目印）とラベルの配置
    const xAxis = createSegment3D(-FLOOR_HALF, 0.002, 0, FLOOR_HALF, 0.002, 0, 0x777777);
    const zAxis = createSegment3D(0, 0.002, -FLOOR_HALF, 0, 0.002, FLOOR_HALF, 0x777777);
    const yAxis = createSegment3D(0, 0, 0, 0, 0.65, 0, 0xaaaaaa);
    scene.add(xAxis, zAxis, yAxis);

    const xLabel = createLabelSprite('X');
    xLabel.position.set(FLOOR_HALF + 0.14, 0.06, 0);
    const zLabel = createLabelSprite('Z');
    zLabel.position.set(0, 0.06, FLOOR_HALF + 0.14);
    const yLabel = createLabelSprite('Y', '#666666');
    yLabel.position.set(0, 0.78, 0);
    scene.add(xLabel, zLabel, yLabel);

    // マテリアル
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
    const originMaterial = new THREE.MeshStandardMaterial({
      color: 0x888888,
      roughness: 0.5,
      metalness: 0.05,
    });

    // 原点マーカーを配置
    const originGeo = new THREE.SphereGeometry(0.04, 16, 16);
    const originMesh = new THREE.Mesh(originGeo, originMaterial);
    originMesh.position.y = 0.02;
    scene.add(originMesh);

    // 移動する立体（箱 + 正面 +X 方向の青い目印）を配置
    const boxWidth = 0.18;
    const boxHeight = 0.16;
    const boxDepth = 0.14;
    const boxGeo = new THREE.BoxGeometry(boxWidth, boxHeight, boxDepth);
    const noseGeo = new THREE.BoxGeometry(0.06, 0.05, 0.06);

    const moverGroup = new THREE.Group();
    const bodyMesh = new THREE.Mesh(boxGeo, bodyMaterial);
    bodyMesh.position.y = boxHeight / 2;
    moverGroup.add(bodyMesh);

    // ローカル +X 側に付けた目印で進行方向（rotation.y）を分かりやすくする
    const noseMesh = new THREE.Mesh(noseGeo, noseMaterial);
    noseMesh.position.set(boxWidth / 2 + 0.03, boxHeight / 2, 0);
    moverGroup.add(noseMesh);
    scene.add(moverGroup);

    // 移動ベクトルの矢印（合成速度）と X / Z 成分線
    const vectorShaft = createSegment3D(0, VECTOR_Y, 0, 0.4, VECTOR_Y, 0, 0xa63744);
    scene.add(vectorShaft);

    const coneHeight = 0.09;
    const coneGeo = new THREE.ConeGeometry(0.04, coneHeight, 12);
    // ConeGeometry の先端は +Y 向きなので、+X 向きに倒しておく
    coneGeo.rotateZ(-Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({ color: 0xa63744 });
    const vectorHead = new THREE.Mesh(coneGeo, coneMat);
    scene.add(vectorHead);

    const compXLine = createSegment3D(0, VECTOR_Y - 0.004, 0, 0.4, VECTOR_Y - 0.004, 0, 0x2b6cb0);
    const compZLine = createSegment3D(0.4, VECTOR_Y - 0.004, 0, 0.4, VECTOR_Y - 0.004, 0.2, 0x2f855a);
    scene.add(compXLine, compZLine);

    // 軌跡ライン（動いた経路を XZ 平面上に残す）
    const trailPositions = new Float32Array(MAX_TRAIL_POINTS * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    const trailMat = new THREE.LineBasicMaterial({ color: 0xa63744 });
    const trailLine = new THREE.Line(trailGeo, trailMat);
    scene.add(trailLine);

    // 移動状態（XZ 平面上の現在位置と軌跡）
    let posX = 0;
    let posZ = 0;
    let trailCount = 0;

    const pushTrailPoint = (x: number, z: number) => {
      const posAttr = trailGeo.getAttribute('position') as THREE.BufferAttribute;
      if (trailCount > 0) {
        const lastX = posAttr.getX(trailCount - 1);
        const lastZ = posAttr.getZ(trailCount - 1);
        // 近い点は間引いて軌跡の上限を有効に使う
        if (Math.hypot(x - lastX, z - lastZ) < 0.015) {
          posAttr.setXYZ(trailCount - 1, x, TRAIL_Y, z);
          posAttr.needsUpdate = true;
          return;
        }
      }

      if (trailCount < MAX_TRAIL_POINTS) {
        posAttr.setXYZ(trailCount, x, TRAIL_Y, z);
        trailCount += 1;
      } else {
        posAttr.setXYZ(MAX_TRAIL_POINTS - 1, x, TRAIL_Y, z);
      }

      trailGeo.setDrawRange(0, trailCount);
      posAttr.needsUpdate = true;
    };

    const updateReadout = () => {
      if (posReadoutRef.current) {
        posReadoutRef.current.textContent = `pos: (x: ${posX.toFixed(2)}, z: ${posZ.toFixed(2)})`;
      }
    };

    const syncVisual = () => {
      // 角度のラジアン変換と cos / sin・速度成分の算出（三角関数＞応用 3 と共通）
      const radian = angleRef.current * (Math.PI / 180);
      const cos = Math.cos(radian);
      const sin = Math.sin(radian);
      const vx = speedRef.current * cos;
      const vz = speedRef.current * sin;

      moverGroup.position.set(posX, 0, posZ);
      // 上から見たとき XZ の θ は時計回りに増える一方、rotation.y は反時計回りが正のため -rad を渡して正面 +X を進行方向に揃える
      moverGroup.rotation.y = -radian;

      const vecX = vx * VECTOR_SCALE;
      const vecZ = vz * VECTOR_SCALE;
      const tipX = posX + vecX;
      const tipZ = posZ + vecZ;

      setSegment3D(vectorShaft, posX, VECTOR_Y, posZ, tipX, VECTOR_Y, tipZ);
      // 矢じりの先端が (tipX, tipZ) に合うよう中心を半長だけ手前にずらす
      vectorHead.position.set(
        tipX - cos * (coneHeight / 2),
        VECTOR_Y,
        tipZ - sin * (coneHeight / 2)
      );
      vectorHead.rotation.y = -radian;

      // 移動ベクトルを X 成分（青）と Z 成分（緑）の直角三角形に分解して見せる
      setSegment3D(compXLine, posX, VECTOR_Y - 0.004, posZ, tipX, VECTOR_Y - 0.004, posZ);
      setSegment3D(compZLine, tipX, VECTOR_Y - 0.004, posZ, tipX, VECTOR_Y - 0.004, tipZ);

      updateReadout();
    };

    const resetToCenter = () => {
      posX = 0;
      posZ = 0;
      trailCount = 0;
      const posAttr = trailGeo.getAttribute('position') as THREE.BufferAttribute;
      posAttr.setXYZ(0, 0, TRAIL_Y, 0);
      trailCount = 1;
      trailGeo.setDrawRange(0, trailCount);
      posAttr.needsUpdate = true;
      haltedRef.current = false;
      playingRef.current = false;
      syncVisual();
    };

    // 床の端に届いたら止める（端判定は三角関数＞応用 3 と共通）
    const stopAtEdge = () => {
      let hitEdge = false;

      if (posX < -MOVE_LIMIT) {
        posX = -MOVE_LIMIT;
        hitEdge = true;
      } else if (posX > MOVE_LIMIT) {
        posX = MOVE_LIMIT;
        hitEdge = true;
      }

      if (posZ < -MOVE_LIMIT) {
        posZ = -MOVE_LIMIT;
        hitEdge = true;
      } else if (posZ > MOVE_LIMIT) {
        posZ = MOVE_LIMIT;
        hitEdge = true;
      }

      if (hitEdge) {
        haltedRef.current = true;
        playingRef.current = false;
        setPlaying(false);
      }
    };

    syncVisualRef.current = syncVisual;
    resetHandlerRef.current = resetToCenter;
    resetToCenter();

    let frameId = 0;
    let lastTime = performance.now();

    // アニメーションループ（毎フレームの速度加算と描画）
    const animate = (now: number) => {
      const delta = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (playingRef.current && !haltedRef.current) {
        // 角度と速さから vx / vz を出し、位置に足す（三角関数＞応用 3 と共通）
        const radian = angleRef.current * (Math.PI / 180);
        const vx = speedRef.current * Math.cos(radian);
        const vz = speedRef.current * Math.sin(radian);

        // 3D の床（XZ 平面）上を動かす：x += vx * s * Δt, z += vz * s * Δt
        posX += vx * SPEED_SCALE * delta;
        posZ += vz * SPEED_SCALE * delta;
        stopAtEdge();
        pushTrailPoint(posX, posZ);
        syncVisual();
      }

      controls.update();
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
    };

    frameId = requestAnimationFrame(animate);

    // アンマウント時にアニメーション停止とリソース解放を行う
    return () => {
      cancelAnimationFrame(frameId);
      syncVisualRef.current = () => {};
      resetHandlerRef.current = () => {};
      controls.dispose();
      renderer.dispose();
      rendererRef.current = null;
      cameraRef.current = null;

      floorGeo.dispose();
      floorMat.dispose();
      gridHelper.geometry.dispose();
      (Array.isArray(gridHelper.material) ? gridHelper.material : [gridHelper.material]).forEach((m) => m.dispose());
      [boundaryLine, xAxis, zAxis, yAxis, vectorShaft, compXLine, compZLine, trailLine].forEach((line) => {
        line.geometry.dispose();
        (line.material as THREE.Material).dispose();
      });
      [xLabel, zLabel, yLabel].forEach((sprite) => {
        const mat = sprite.material as THREE.SpriteMaterial;
        if (mat.map) mat.map.dispose();
        mat.dispose();
      });
      originGeo.dispose();
      originMaterial.dispose();
      boxGeo.dispose();
      noseGeo.dispose();
      bodyMaterial.dispose();
      noseMaterial.dispose();
      coneGeo.dispose();
      coneMat.dispose();

      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    };
  }, []);

  const handleReset = () => {
    setPlaying(false);
    setAngle(INITIAL_ANGLE);
    setSpeed(INITIAL_SPEED);
    angleRef.current = INITIAL_ANGLE;
    speedRef.current = INITIAL_SPEED;
    resetHandlerRef.current();
  };

  const rad = angle * (Math.PI / 180);
  const vx = speed * Math.cos(rad);
  const vz = speed * Math.sin(rad);

  // 描画内容（再生・停止・リセットと角度・速さの操作は三角関数＞応用 3 と共通）
  return (
    <Frame className="frame">
      <Figure ref={figureElm}></Figure>
      <div className="readout">
        <div className="axis">XZ 平面: x += vx · s · Δt, z += vz · s · Δt</div>
        <div>θ: {angle}° / speed: {speed}</div>
        <div>
          <span className="comp-x">vx: {vx.toFixed(2)}</span>
          {' / '}
          <span className="comp-z">vz: {vz.toFixed(2)}</span>
        </div>
        <div ref={posReadoutRef}>pos: (x: 0.00, z: 0.00)</div>
        <div className="vec">赤矢印: 移動ベクトル / 青: vx / 緑: vz</div>
        <div className="rot">rotation.y: -θ（正面 +X 青が進行方向）</div>
      </div>
      <div className="controller">
        <div className="buttons">
          <button type="button" onClick={() => setPlaying(true)} disabled={playing}>再生</button>
          <button type="button" onClick={() => setPlaying(false)} disabled={!playing}>停止</button>
          <button type="button" onClick={handleReset}>リセット</button>
        </div>
        <div className="control">
          <label htmlFor="angle">角度: {angle}度</label>
          <input
            id="angle"
            type="range"
            min="0"
            max="360"
            step="1"
            value={angle}
            onChange={(e) => setAngle(Number(e.target.value))}
          />
        </div>
        <div className="control">
          <label htmlFor="speed">速さ: {speed}</label>
          <input
            id="speed"
            type="range"
            min="20"
            max="120"
            step="5"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
          />
        </div>
      </div>
    </Frame>
  );
}

export default Inner;
