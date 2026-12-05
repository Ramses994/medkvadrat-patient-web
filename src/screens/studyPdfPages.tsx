import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { pdfDocumentParams, preventStudyContextMenu } from './studyView';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export function StudyPdfPages({ data }: { data: Uint8Array }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    const task = pdfjs.getDocument(pdfDocumentParams(data));
    void (async () => {
      try {
        const pdf = await task.promise;
        if (cancelled) return;
        host.replaceChildren();
        for (let i = 1; i <= pdf.numPages; i += 1) {
          if (cancelled) return;
          const page = await pdf.getPage(i);
          const viewport = page.getViewport({ scale: 1.2 });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.draggable = false;
          canvas.addEventListener('contextmenu', (event) => event.preventDefault());
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setFailed(true);
            return;
          }
          await page.render({ canvasContext: ctx, viewport }).promise;
          if (cancelled) return;
          host.appendChild(canvas);
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      void task.destroy();
    };
  }, [data]);

  return (
    <div
      ref={hostRef}
      className="study-pages"
      tabIndex={0}
      onContextMenu={preventStudyContextMenu}
      onDragStart={preventStudyContextMenu}
    >
      {failed ? <p className="muted">Файл обследования недоступен.</p> : null}
    </div>
  );
}
