import './styles.css';
import { ArenaApp, type ArenaElements } from './app/ArenaApp';
import { WebGLUnavailableError } from './rendering/RendererHost';

function queryRequired<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) {
    throw new Error(`Missing required DOM element: ${selector}`);
  }
  return element;
}

function showFatalError(elements: ArenaElements, message: string): void {
  elements.boot.classList.remove('is-hidden');
  elements.boot.classList.add('is-error');
  elements.boot.removeAttribute('aria-hidden');
  elements.bootStatus.textContent = message;
}

async function bootstrap(): Promise<void> {
  const elements: ArenaElements = {
    canvas: queryRequired<HTMLCanvasElement>('#arena-canvas'),
    stage: queryRequired<HTMLElement>('#stage'),
    hudRoot: queryRequired<HTMLElement>('#hud'),
    boot: queryRequired<HTMLElement>('#boot'),
    bootStatus: queryRequired<HTMLElement>('[data-boot-status]'),
  };

  let app: ArenaApp | null = null;
  try {
    app = await ArenaApp.create(elements);
    app.start();
  } catch (error) {
    console.error('[Frostspire] Failed to initialize arena:', error);
    const message =
      error instanceof WebGLUnavailableError
        ? 'WebGL is unavailable on this device or browser.'
        : 'Could not initialize the 3D arena. Please reload or try another browser.';
    showFatalError(elements, message);
    return;
  }

  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    app?.dispose();
    showFatalError(elements, 'Graphics context was lost. Reload the page to restore the arena.');
  };

  elements.canvas.addEventListener('webglcontextlost', handleContextLost, { once: true });

  window.addEventListener('beforeunload', () => {
    elements.canvas.removeEventListener('webglcontextlost', handleContextLost);
    app?.dispose();
  });
}

void bootstrap();

