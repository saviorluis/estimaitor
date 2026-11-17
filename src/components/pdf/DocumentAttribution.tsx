import React from 'react';
import { Text } from '@react-pdf/renderer';
import { DOCUMENT_ATTRIBUTION } from '@/lib/attribution';

/** One discreet credit line. Place it once, at the end of a document. */
export function DocumentAttribution() {
  return (
    <Text
      style={{
        marginTop: 4,
        fontSize: 7,
        color: '#9ca3af',
        textAlign: 'center',
        fontWeight: 'normal',
      }}
    >
      {DOCUMENT_ATTRIBUTION}
    </Text>
  );
}
