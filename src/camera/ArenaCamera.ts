import { PerspectiveCamera } from 'three';
import { CAMERA_RIG, computeCameraPose } from './cameraRig';

/** One fixed, slightly elevated arena camera that adapts to viewport aspect. */
export class ArenaCamera {
  readonly camera: PerspectiveCamera;

  constructor(aspect: number) {
    this.camera = new PerspectiveCamera(CAMERA_RIG.fov, aspect, CAMERA_RIG.near, CAMERA_RIG.far);
    this.resize(aspect);
  }

  resize(aspect: number): void {
    const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : CAMERA_RIG.landscapeAspect;
    const pose = computeCameraPose(safeAspect);

    this.camera.aspect = safeAspect;
    this.camera.fov = pose.fov;
    this.camera.position.set(pose.position[0], pose.position[1], pose.position[2]);
    this.camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  dispose(): void {
    // PerspectiveCamera owns no GPU resources; kept for symmetry with other rigs.
  }
}
