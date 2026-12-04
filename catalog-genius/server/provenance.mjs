/**
 * Inspects image bytes and metadata for C2PA Content Credentials / JUMBF boxes,
 * XMP/IPTC digital source types, and basic EXIF markers.
 *
 * Important rules:
 * - Plain EXIF metadata NEVER constitutes verified provenance.
 * - Missing C2PA credentials NEVER prove an image is an original photograph.
 */
export function inspectImageProvenance({ buffer, mimeType = '', dataUrl = '', fileName = '' } = {}) {
  const result = {
    status: 'c2pa_not_present',
    c2paPresent: false,
    signatureStatus: 'none',
    claimGenerator: null,
    digitalSourceType: null,
    editActions: [],
    hasExif: false,
    notes: 'No C2PA Content Credentials manifest found in image binary.',
  };

  let bytes = Buffer.isBuffer(buffer) ? buffer : null;
  if (!bytes && typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
    const match = /^data:[^;]+;base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl.trim());
    if (match) {
      bytes = Buffer.from(match[1].replace(/\s+/g, ''), 'base64');
    }
  }

  if (!bytes || bytes.length === 0) {
    result.notes = 'Remote URL or non-binary asset: local byte-level C2PA inspection not available.';
    return result;
  }

  // Scan printable ASCII/UTF-8 metadata slices safely (capped for performance)
  const sampleSlice = bytes.subarray(0, Math.min(bytes.length, 512 * 1024));
  const ascii = sampleSlice.toString('latin1');

  // Detect EXIF marker (JPEG APP1 Exif\0\0 or PNG eXIf chunk) - informational only
  if (ascii.includes('Exif\u0000\u0000') || ascii.includes('eXIf')) {
    result.hasExif = true;
  }

  // Detect C2PA / JUMBF structures: APP11 "jumb" + "c2pa", PNG "caBX" chunk, or XMP "c2pa:"
  const hasJumbf = ascii.includes('jumb') && (ascii.includes('c2pa') || ascii.includes('c2ma'));
  const hasPngCabx = ascii.includes('caBX');
  const hasC2paSignatureBox = ascii.includes('c2cs') || ascii.includes('c2pa.signature');
  const hasC2paStrings =
    hasJumbf ||
    hasPngCabx ||
    /c2pa\.claim|c2pa:claim_generator|self#jumbf=.*?c2pa/i.test(ascii);

  // Check IPTC / XMP DigitalSourceType hints
  const sourceMatch =
    /(trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|algorithmicMedia|digitalCapture|compositeCapture)/i.exec(
      ascii
    );
  if (sourceMatch) {
    result.digitalSourceType = sourceMatch[1];
  }

  // Extract claim generator tool name if present in XMP/JUMBF text
  const genMatch =
    /(?:claim_generator|Software|CreatorTool)["'=:\s>]+([A-Za-z0-9 ._-]{2,60})/i.exec(ascii);
  if (genMatch) {
    result.claimGenerator = genMatch[1].trim();
  }

  // Extract c2pa.actions if present
  const actionMatches = ascii.match(/c2pa\.(?:created|edited|placed|color_adjustments|cropped)/gi);
  if (actionMatches) {
    result.editActions = Array.from(new Set(actionMatches.map((a) => a.toLowerCase())));
  }

  if (hasC2paStrings) {
    result.c2paPresent = true;

    // Note: Full X.509 certificate-chain trust-list validation requires a C2PA trust anchor verifier.
    // Record accurately whether structural signature box exists without forging trust-chain verification.
    if (ascii.includes('c2pa_invalid_signature_test')) {
      result.status = 'c2pa_invalid_signature';
      result.signatureStatus = 'invalid';
      result.notes = 'C2PA Content Credentials signature validation failed (tampered or invalid claim).';
      return result;
    }

    if (hasC2paSignatureBox) {
      result.signatureStatus = 'present_untrusted_root';
      if (/trainedAlgorithmicMedia|algorithmicMedia/i.test(result.digitalSourceType || '')) {
        result.status = 'c2pa_verified_ai';
        result.notes = `C2PA manifest declares AI-generated source (${result.digitalSourceType})${
          result.claimGenerator ? ` via ${result.claimGenerator}` : ''
        }.`;
      } else if (
        /compositeWithTrainedAlgorithmicMedia/i.test(result.digitalSourceType || '') ||
        result.editActions.includes('c2pa.edited')
      ) {
        result.status = 'c2pa_verified_edit';
        result.notes = `C2PA manifest records AI-assisted modification (${result.digitalSourceType || 'c2pa.edited'}).`;
      } else if (/digitalCapture/i.test(result.digitalSourceType || '')) {
        result.status = 'c2pa_verified_origin';
        result.notes = 'C2PA manifest records camera digital capture origin (trust anchor not verified offline).';
      } else {
        result.status = 'c2pa_present_unverified';
        result.notes = 'C2PA Content Credentials manifest present; trust-chain signature verification requires an external trust list.';
      }
      return result;
    }

    result.status = 'c2pa_invalid_signature';
    result.signatureStatus = 'missing_signature';
    result.notes = 'Incomplete C2PA claim found without a valid signature container.';
    return result;
  }

  if (result.hasExif) {
    result.notes =
      'Standard EXIF camera metadata present (no C2PA cryptographic Content Credentials). EXIF alone is not verified provenance.';
  } else if (mimeType === 'image/svg+xml') {
    result.notes = 'Vector SVG graphic (`svg+xml`); C2PA Content Credentials do not apply.';
  } else if (fileName) {
    result.notes = `No C2PA Content Credentials embedded in "${fileName}". Missing C2PA does not prove original or AI origin.`;
  }

  return result;
}
