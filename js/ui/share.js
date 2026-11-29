// Compartir o descargar archivos. En iOS standalone se intenta la hoja de compartir con archivo;
// si no existe (o falla), se descarga con <a download> + Blob.
// IMPORTANTE: llamar directamente desde el gestor de un toque (la hoja de compartir exige gesto del usuario).

/** @returns {Promise<'shared'|'downloaded'|'cancelled'>} */
export async function shareOrDownload({ filename, mime, content }) {
  const blob = new Blob([content], { type: mime });

  try {
    const file = new File([blob], filename, { type: mime });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return 'shared';
    }
  } catch (error) {
    if (error?.name === 'AbortError') return 'cancelled';
    // Cualquier otro fallo: caemos a la descarga.
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener noreferrer';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return 'downloaded';
}
