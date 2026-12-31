import React, { useState, useEffect, useRef } from 'react';
import styled from 'styled-components';
import * as THREE from 'three/src/Three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';


// CSS in JS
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
    background: rgba(255, 255, 255, 0.85);
    border-radius: 6px;
    font-family: monospace;
    font-size: 13px;
    line-height: 1.6;
    color: #222;
    pointer-events: none;
    .cos {
      color: #2b6cb0;
    }
    .sin {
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
    gap: 12px;
    .buttons {
      display: flex;
      gap: 8px;
      button {
        padding: 4px 12px;
        border: 1px solid #fff;
        border-radius: 4px;
        background: #555;
        color: #fff;
        font-size: 14px;
        cursor: pointer;
        &:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
      }
    }
    .speed {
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


const createSegment = (
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  z: number,
  color: number
): THREE.Line => {
  const geometry = new THREE.BufferGeometry();
  const vertices = new Float32Array([x1, y1, z, x2, y2, z]);
  geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  const material = new THREE.LineBasicMaterial({ color });
  return new THREE.Line(geometry, material);
};

const setSegment = (
  line: THREE.Line,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  z: number
): void => {
  const position = line.geometry.getAttribute('position') as THREE.BufferAttribute;
  position.setXYZ(0, x1, y1, z);
  position.setXYZ(1, x2, y2, z);
  position.needsUpdate = true;
};

const createLabelSprite = (text: string): THREE.Sprite => {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context) {
    context.font = 'bold 36px sans-serif';
    context.fillStyle = '#333333';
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


// Component
function Inner() {
  const [canvasSize, setCanvasSize] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [secondsPerLap, setSecondsPerLap] = useState(6);

  const figureElm = useRef<HTMLElement>(null);
  const angleRef = useRef(0);
  const playingRef = useRef(playing);
  const secondsPerLapRef = useRef(secondsPerLap);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  const thetaElm = useRef<HTMLSpanElement>(null);
  const radElm = useRef<HTMLSpanElement>(null);
  const cosElm = useRef<HTMLSpanElement>(null);
  const sinElm = useRef<HTMLSpanElement>(null);

  playingRef.current = playing;
  secondsPerLapRef.current = secondsPerLap;

  const changeCanvasSize = (canvasElmWidth: number) => {
    if (canvasElmWidth < 900) {
      setCanvasSize(canvasElmWidth);
    } else {
      setCanvasSize(900);
    }
  };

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

  useEffect(() => {
    if (rendererRef.current && cameraRef.current && canvasSize > 0) {
      rendererRef.current.setSize(canvasSize, canvasSize);
      cameraRef.current.aspect = 1;
      cameraRef.current.updateProjectionMatrix();
    }
  }, [canvasSize]);

  useEffect(() => {
    if (!figureElm.current) return;

    const initialSize = Math.min(figureElm.current.clientWidth || 900, 900);
    const radius = 1;

    // Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeeeeee);

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(initialSize, initialSize);
    rendererRef.current = renderer;

    if (figureElm.current.firstChild) {
      figureElm.current.removeChild(figureElm.current.firstChild);
    }
    figureElm.current.appendChild(renderer.domElement);

    // Camera (+Y up, looking at XY plane)
    const fov = 35;
    const aspect = 1;
    const near = 0.1;
    const far = 100;
    const camera = new THREE.PerspectiveCamera(fov, aspect, near, far);
    camera.position.set(0, 0, 5.2);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 0, 0);
    controls.update();

    // Light
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambientLight);
    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(2, 3, 5);
    scene.add(directionalLight);

    // Unit circle
    const circleSegments = 128;
    const circlePositions = new Float32Array(circleSegments * 3);
    for (let i = 0; i < circleSegments; i++) {
      const t = (i / circleSegments) * Math.PI * 2;
      circlePositions[i * 3] = Math.cos(t) * radius;
      circlePositions[i * 3 + 1] = Math.sin(t) * radius;
      circlePositions[i * 3 + 2] = 0;
    }
    const circleGeo = new THREE.BufferGeometry();
    circleGeo.setAttribute('position', new THREE.BufferAttribute(circlePositions, 3));
    const circleMat = new THREE.LineBasicMaterial({ color: 0x666666 });
    const circleLine = new THREE.LineLoop(circleGeo, circleMat);
    scene.add(circleLine);

    // Axes
    const xAxis = createSegment(-1.25, 0, 1.25, 0, 0, 0x888888);
    const yAxis = createSegment(0, -1.25, 0, 1.25, 0, 0x888888);
    scene.add(xAxis, yAxis);

    const xLabel = createLabelSprite('X');
    xLabel.position.set(1.36, 0, 0);
    const yLabel = createLabelSprite('Y');
    yLabel.position.set(0, 1.36, 0);
    scene.add(xLabel, yLabel);

    // Projection and component lines
    const projVertical = createSegment(1, 0, 1, 0, 0.001, 0x999999);
    const projHorizontal = createSegment(0, 0, 1, 0, 0.001, 0x999999);
    const cosLine = createSegment(0, 0, 1, 0, 0.002, 0x2b6cb0);
    const sinLine = createSegment(0, 0, 0, 0, 0.002, 0x2f855a);
    const radiusLine = createSegment(0, 0, 1, 0, 0.003, 0xa63744);
    scene.add(projVertical, projHorizontal, cosLine, sinLine, radiusLine);

    // Center point & orbiting point
    const pointMaterial = new THREE.MeshStandardMaterial({
      color: 0xa63744,
      roughness: 0.4,
      metalness: 0.1,
    });
    const centerGeo = new THREE.SphereGeometry(0.035, 16, 16);
    const centerMesh = new THREE.Mesh(centerGeo, pointMaterial);
    scene.add(centerMesh);

    const pointGeo = new THREE.SphereGeometry(0.06, 24, 24);
    const pointMesh = new THREE.Mesh(pointGeo, pointMaterial);
    scene.add(pointMesh);

    const updateVisual = (angleDeg: number) => {
      const rad = angleDeg * (Math.PI / 180);
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const x = cos * radius;
      const y = sin * radius;

      // Three.js は上が +Y なので sin は反転しない
      pointMesh.position.set(x, y, 0);

      setSegment(projVertical, x, 0, x, y, 0.001);
      setSegment(projHorizontal, 0, y, x, y, 0.001);
      setSegment(cosLine, 0, 0, x, 0, 0.002);
      setSegment(sinLine, 0, 0, 0, y, 0.002);
      setSegment(radiusLine, 0, 0, x, y, 0.003);

      if (thetaElm.current) thetaElm.current.textContent = angleDeg.toFixed(1);
      if (radElm.current) radElm.current.textContent = rad.toFixed(4);
      if (cosElm.current) cosElm.current.textContent = cos.toFixed(4);
      if (sinElm.current) sinElm.current.textContent = sin.toFixed(4);
    };

    updateVisual(angleRef.current);

    let frameId = 0;
    let lastTime = performance.now();

    const animate = (now: number) => {
      const delta = (now - lastTime) / 1000;
      lastTime = now;

      if (playingRef.current) {
        const degreesPerSecond = 360 / secondsPerLapRef.current;
        angleRef.current = (angleRef.current + delta * degreesPerSecond) % 360;
        updateVisual(angleRef.current);
      }

      controls.update();
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
    };

    frameId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(frameId);
      controls.dispose();
      renderer.dispose();
      rendererRef.current = null;
      cameraRef.current = null;

      circleGeo.dispose();
      circleMat.dispose();
      [xAxis, yAxis, projVertical, projHorizontal, cosLine, sinLine, radiusLine].forEach((line) => {
        line.geometry.dispose();
        (line.material as THREE.Material).dispose();
      });
      [xLabel, yLabel].forEach((sprite) => {
        const mat = sprite.material as THREE.SpriteMaterial;
        if (mat.map) mat.map.dispose();
        mat.dispose();
      });
      centerGeo.dispose();
      pointGeo.dispose();
      pointMaterial.dispose();

      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    };
  }, []);

  // JSX
  return (
    <Frame className="frame">
      <Figure ref={figureElm}></Figure>
      <div className="readout">
        <div>θ: <span ref={thetaElm}>0.0</span>° (<span ref={radElm}>0.0000</span> rad)</div>
        <div className="cos">cos (x): <span ref={cosElm}>1.0000</span></div>
        <div className="sin">sin (y): <span ref={sinElm}>0.0000</span></div>
      </div>
      <div className="controller">
        <div className="buttons">
          <button type="button" onClick={() => setPlaying(true)} disabled={playing}>再生</button>
          <button type="button" onClick={() => setPlaying(false)} disabled={!playing}>停止</button>
        </div>
        <div className="speed">
          <label htmlFor="seconds-per-lap">1周にかかる時間: {secondsPerLap}秒</label>
          <input
            id="seconds-per-lap"
            type="range"
            min="2"
            max="12"
            step="1"
            value={secondsPerLap}
            onChange={(e) => setSecondsPerLap(Number(e.target.value))}
          />
        </div>
      </div>
    </Frame>
  );
}

export default Inner;
