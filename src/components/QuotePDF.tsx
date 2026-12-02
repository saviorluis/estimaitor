import React from 'react';
import { Document, Page, Text, View, StyleSheet, Font, Image } from '@react-pdf/renderer';
import { EstimateData, FormData } from '@/lib/types';
import {
  formatCurrency,
  getQuoteCounter,
  getCapabilityStatementImage,
  getQuoteDocumentAmounts
} from '@/lib/utils';
import { companyDisplayName, isUsableImageSrc } from '@/lib/companySettings';
import { PROJECT_SCOPES, PRESSURE_WASHING_RATES, PRESSURE_WASHING_PAYMENT_TERMS, SCOPE_OF_WORK, splitPrincipalAndVctSqFt } from '@/lib/constants';
import {
  getPressureWashingLineTitle,
  getPressureWashingScopeText,
  isPressureWashingJob,
} from '@/lib/pressureWashDocs';
import { formatSalesTaxPercent } from '@/lib/salesTax';
import type { ProposalDocument } from '@/lib/proposals';
import { ProposalFactLines, ProposalLineItemRows, ProposalTextSection } from './proposal/ProposalPdfParts';
import { DocumentAttribution } from './pdf/DocumentAttribution';

// Register fonts
Font.register({
  family: 'Roboto',
  fonts: [
    { src: 'https://cdnjs.cloudflare.com/ajax/libs/ink/3.1.10/fonts/Roboto/roboto-regular-webfont.ttf', fontWeight: 'normal' },
    { src: 'https://cdnjs.cloudflare.com/ajax/libs/ink/3.1.10/fonts/Roboto/roboto-bold-webfont.ttf', fontWeight: 'bold' },
    { src: 'https://cdnjs.cloudflare.com/ajax/libs/ink/3.1.10/fonts/Roboto/roboto-italic-webfont.ttf', fontWeight: 'normal', fontStyle: 'italic' },
    { src: 'https://cdnjs.cloudflare.com/ajax/libs/ink/3.1.10/fonts/Roboto/roboto-bolditalic-webfont.ttf', fontWeight: 'bold', fontStyle: 'italic' },
  ],
});

// Create styles
const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
  },
  page: {
    flexDirection: 'column',
    backgroundColor: '#FFFFFF',
    padding: 30,
    fontFamily: 'Roboto',
  },
  section: {
    margin: 10,
    padding: 10,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  leftSide: {
    width: '50%',
  },
  rightSide: {
    width: '50%',
    alignItems: 'flex-end',
  },
  logoAndCompany: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 15,
  },
  quoteInfoBelow: {
    alignItems: 'flex-end',
  },
  companyInfo: {
    width: '50%',
  },
  quoteInfo: {
    width: '50%',
    alignItems: 'flex-end',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 30,  // Increased margin to create more space before logo
    textAlign: 'center'
  },
  subtitle: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#CCCCCC',
    paddingBottom: 5,
  },
  companyName: {
    fontSize: 16,
    fontWeight: 'bold',
  },
  companyDetails: {
    fontSize: 10,
    marginBottom: 3,
  },
  quoteTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#0066CC',
  },
  quoteDetails: {
    fontSize: 10,
    marginBottom: 3,
  },
  serviceDescription: {
    marginBottom: 10,
  },
  serviceTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 5,
  },
  serviceInfo: {
    fontSize: 10,
    marginBottom: 3,
  },
  clientCompany: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 20,
    color: '#4A5568',
  },
  infoGrid: {
    flexDirection: 'row',
    marginBottom: 20,
  },
  infoColumn: {
    width: '50%',
  },
  infoLabel: {
    fontSize: 10,
    fontWeight: 'bold',
    marginBottom: 2,
  },
  infoValue: {
    fontSize: 10,
    marginBottom: 5,
  },
  table: {
    display: 'flex',
    width: 'auto',
    borderStyle: 'solid',
    borderWidth: 1,
    borderColor: '#CCCCCC',
    marginBottom: 20,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#CCCCCC',
  },
  tableHeader: {
    backgroundColor: '#F0F0F0',
    flexDirection: 'row',
  },
  tableCell: {
    padding: 5,
    fontSize: 10,
  },
  descriptionCell: {
    width: '70%',
    borderRightWidth: 1,
    borderRightColor: '#CCCCCC',
  },
  amountCell: {
    width: '30%',
    justifyContent: 'flex-start',
    alignItems: 'flex-start',
  },
  subtotalRow: {
    backgroundColor: '#F0F0F0',
    marginTop: 5,
  },
  bold: {
    fontWeight: 'bold',
  },
  notes: {
    fontSize: 10,
    marginBottom: 20,
  },
  terms: {
    fontSize: 10,
    marginBottom: 20,
  },
  signatureSection: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  signatureColumn: {
    width: '45%',
  },
  signatureLine: {
    borderBottomWidth: 1,
    borderBottomColor: '#000000',
    marginBottom: 5,
    marginTop: 20,
    width: '100%',
  },
  signatureLabel: {
    fontSize: 8,
  },
  signatureBox: {
    width: '45%',
  },
  signatureTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#CCCCCC',
    paddingBottom: 5,
  },
  footer: {
    position: 'absolute',
    bottom: 30,
    left: 30,
    right: 30,
    textAlign: 'center',
    fontSize: 8,
    color: '#666666',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 5,
    fontSize: 10,
  },
  subtotalText: {
    fontWeight: 'bold',
    fontSize: 10,
  },
  totalText: {
    fontWeight: 'bold',
    fontSize: 11,
  },
  logoContainer: {
    width: 200,
    height: 100,
    marginBottom: 30,  // Increased margin to create more space after logo
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center'
  },
  logo: {
    width: 120,
    height: 120,
    objectFit: 'contain'
  },
  companyHeader: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    marginBottom: 30  // Increased margin to create more space
  },
  quoteDate: {
    fontSize: 10,
    marginBottom: 3,
  },
  quoteExpiry: {
    fontSize: 10,
    marginBottom: 3,
  },
  lineItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 5,
    fontSize: 10,
  },
  lineItemContent: {
    width: '70%',
  },
  lineItemTitle: {
    fontWeight: 'bold',
  },
  lineItemDescription: {
    fontSize: 9,
  },
  lineItemAmount: {
    width: '30%',
    textAlign: 'right',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    marginBottom: 5,
  },
  clientText: {
    fontSize: 10,
    marginBottom: 2,
  },
  projectText: {
    fontSize: 10,
    marginBottom: 2,
  },
  scopeText: {
    fontSize: 10,
    marginTop: 5,
  },
  termsText: {
    fontSize: 10,
    marginTop: 5,
  },
  contactText: {
    fontSize: 10,
    marginTop: 5,
  },
  companyContactText: {
    fontSize: 10,
    lineHeight: 1.4,
    textAlign: 'center',
  },
  contactNote: {
    fontSize: 10,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  summaryLabel: {
    fontSize: 10,
    fontWeight: 'bold',
  },
  summaryAmount: {
    fontSize: 10,
  },
  totalRow: {
    backgroundColor: '#E6F0FF',
    marginTop: 10,
  },
  totalLabel: {
    fontSize: 10,
    fontWeight: 'bold',
  },
  totalAmount: {
    fontSize: 10,
    fontWeight: 'bold',
  },
  clientName: {
    fontSize: 14,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 5,
  },
  projectInfo: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 3,
  },
  quoteNumber: {
    fontSize: 12,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 30,
  },
  contactLine: {
    fontSize: 11,
    textAlign: 'center',
    marginBottom: 3,
  },
  addressLine: {
    fontSize: 11,
    textAlign: 'center',
    marginBottom: 3,
  },
  websiteLine: {
    fontSize: 11,
    textAlign: 'center',
  },
  summaryBox: {
    backgroundColor: '#f8f9fa',
    border: '1px solid #e9ecef',
    borderRadius: 4,
    padding: 12,
    marginHorizontal: 20,
  },
  summaryTitle: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#2c3e50',
    marginBottom: 6,
    textAlign: 'center',
  },
  summaryText: {
    fontSize: 9,
    color: '#34495e',
    lineHeight: 1.4,
    textAlign: 'center',
  },
});

// Get cleaning type display name
const getCleaningTypeDisplay = (type: string): string => {
  switch (type) {
    case 'rough': return 'Rough Clean';
    case 'final': return 'Final Clean';
    case 'final_touchup': return 'Final & Touchup Clean';
    case 'rough_final': return 'Rough & Final Clean';
    case 'rough_final_touchup': return 'Rough, Final & Touch-up Clean';
    case 'pressure_washing': return 'Pressure Washing Services';
    default: return type;
  }
};

// Get project type display name
const getProjectTypeDisplay = (type: string): string => {
  switch (type) {
    case 'jewelry_store': return 'Jewelry Store';
    case 'grocery_store': return 'Organic Grocery Store';
    case 'hardware_store': return 'Hardware Store';
    case 'fast_food': return 'Fast Food Restaurant';
    case 'yoga_studio': return 'Yoga Studio';
    case 'kids_fitness': return 'Children\'s Fitness Center';
    case 'bakery': return 'Bakery';
    case 'interactive_toy_store': return 'Interactive Toy Store';
    case 'coffee_shop': return 'Coffee Shop';
    case 'assisted_living': return 'Assisted Living Facility';
    case 'truck_stop': return 'Truck Stop';
    case 'luxury_garage': return 'Luxury Garage';
    default: return type.charAt(0).toUpperCase() + type.slice(1).replace('_', ' ');
  }
};

// Get scope of work text
const getScopeOfWork = (formData: FormData): string => {
  if (isPressureWashingJob(formData)) {
    return `${getPressureWashingScopeText(formData)}\nIncludes all necessary equipment, supplies, labor, and travel expenses.`;
  }
  // Skip scope of work for window_cleaning_only cleaning type
  if (formData.cleaningType === 'window_cleaning_only') {
    return '';
  }

  const scope = PROJECT_SCOPES[formData.projectType];
  if (!scope) return 'No specific scope of work defined for this project type.';

  const floorSplit = splitPrincipalAndVctSqFt(
    formData.squareFootage || 0,
    Boolean(formData.hasVCT),
    formData.vctSquareFootage || 0
  );
  const scopeSqFt = formData.hasVCT ? floorSplit.principal : (formData.squareFootage || 0);
  let baseScope = scope.replace('___ Sq Ft ___', `${scopeSqFt.toLocaleString()} Sq Ft`);
  baseScope += ' Includes all necessary equipment, supplies, labor, and travel expenses.';

  if (formData.cleaningType === 'rough_final_touchup') {
    baseScope += '\n\nThree-Stage Cleaning Schedule:\n• Rough Clean: During construction\n• Final Clean: After construction completion\n• Touch-up Clean: Before client move-in/opening';
  }

  if (formData.hasVCT && floorSplit.vct > 0) {
    baseScope += `\n\nVCT Flooring Services: Professional stripping, waxing, and buffing of ${floorSplit.vct.toLocaleString()} sq ft of vinyl composition tile (this area is excluded from the principal cleaning square footage above).`;
  }

  if (formData.needsPressureWashing && formData.pressureWashingArea > 0) {
    baseScope += '\n\nPressure Washing Services: Professional-grade cleaning solutions and equipment for exterior/concrete surfaces.';
  }

  if (formData.stayingOvernight) {
    baseScope += '\n\nOvernight Accommodations: Hotel accommodations and per diem expenses for staff.';
  }

  if (formData.projectType === 'jewelry_store' && formData.numberOfDisplayCases > 0) {
    baseScope += '\n\nDisplay Case Cleaning: Cleaning and maintenance of display cases.';
  }

  if (
    formData.projectType === 'truck_stop' &&
    formData.truckStopIncludesFastFood &&
    (formData.truckStopFastFoodSquareFootage ?? 0) > 0
  ) {
    const ff = (formData.truckStopFastFoodSquareFootage || 0).toLocaleString();
    baseScope += `\n\nFast Food / QSR Area (${ff} sq ft): Degrease and sanitize kitchen lines, hood zones (exterior surfaces), food prep counters, dining seating, and condiment stations.`;
  }

  if (formData.urgencyLevel > 5) {
    baseScope += '\n\nUrgency Adjustment: Priority scheduling (Level ' + formData.urgencyLevel + '/10) for expedited timeline.';
  }

  return baseScope;
};

// Add a safe formatter to prevent errors in the PDF generation
const formatValue = (value: string | number | undefined | null, defaultValue: string = ''): string => {
  if (value === undefined || value === null) return defaultValue;
  return String(value);
};

interface QuotePDFProps {
  estimateData: EstimateData & {
    adjustedLineItems?: {
      [key: string]: number;
    };
  };
  formData: FormData;
  companyInfo: {
    name: string;
    address: string;
    city: string;
    phone: string;
    email: string;
    website: string;
    logoSrc?: string;
    capabilityStatementSrc?: string;
  };
  clientInfo: {
    name: string;
    company: string;
    address: string;
    email: string;
    phone: string;
  };
  quoteInfo: {
    quoteNumber: string;
    date: string;
    validUntil: string;
    projectName: string;
    projectAddress: string;
    notes: string;
    terms: string;
  };
  /** Pre-tax total (labor + fees + markup) — must match browser breakdown; keeps PDF in sync when parent passes it */
  preTaxSubtotal?: number;
  /** Resolved proposal for template-driven services; when present it supplies all service content. */
  proposal?: ProposalDocument | null;
}

const QuotePDF: React.FC<QuotePDFProps> = ({
  estimateData,
  formData,
  companyInfo,
  clientInfo,
  quoteInfo,
  preTaxSubtotal,
  proposal
}) => {
  const logoSrc = isUsableImageSrc(companyInfo.logoSrc) ? companyInfo.logoSrc : '';
  const displayName = companyDisplayName(companyInfo.name);
  const capabilitySrc = isUsableImageSrc(companyInfo.capabilityStatementSrc)
    ? companyInfo.capabilityStatementSrc
    : getCapabilityStatementImage(formData.projectType, formData.squareFootage);
  const floorSplit = splitPrincipalAndVctSqFt(
    formData.squareFootage || 0,
    Boolean(formData.hasVCT),
    formData.vctSquareFootage || 0
  );

  const legacyAmounts = getQuoteDocumentAmounts(formData, estimateData, preTaxSubtotal);
  const { windowQuoteShare, subtotalForPrimaryService, truckStopSplit } = legacyAmounts;
  const { subtotal, taxRate, salesTax, finalTotal } = proposal?.amounts
    ? { ...proposal.amounts, finalTotal: proposal.amounts.total }
    : legacyAmounts;

  const coverTitle: [string, string] =
    proposal?.coverTitle ??
    (isPressureWashingJob(formData) ? ['PRESSURE WASHING', 'PROPOSAL'] : ['POST CONSTRUCTION', 'CLEANING PROPOSAL']);
  const showCapabilityStatement = proposal ? proposal.showCapabilityStatement : !isPressureWashingJob(formData);
  const notes = (quoteInfo.notes || '').trim();

  return (
    <Document>
      <Page size="LETTER" style={styles.page}>
        <View style={{ flex: 1, padding: 40 }}>
          {/* Logo (optional — no default contractor asset) */}
          {logoSrc ? (
            <View style={{ alignItems: 'center', marginBottom: 30 }}>
              <Image src={logoSrc} style={{ width: 120, height: 120 }} />
            </View>
          ) : null}
          
          {/* Title */}
          <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 20, color: '#2563eb' }}>
                {coverTitle[0]}
              </Text>
          <Text style={{ fontSize: 24, fontWeight: 'bold', textAlign: 'center', marginBottom: 40, color: '#2563eb' }}>
                {coverTitle[1]}
          </Text>

          {/* Center Content */}
          <View style={{ flex: 1, justifyContent: 'flex-start', alignItems: 'center', marginTop: 40 }}>
            <Text style={{ fontSize: 16, textAlign: 'center', marginBottom: 15, color: '#4A5568' }}>
              Prepared For:
            </Text>
            {clientInfo.company && (
              <Text style={{ fontSize: 20, fontWeight: 'bold', textAlign: 'center', marginBottom: 30 }}>
                {clientInfo.company}
              </Text>
            )}

            {/* Project Info */}
            <Text style={{ fontSize: 14, textAlign: 'center', marginBottom: 8 }}>
            Project: {quoteInfo.projectName}
          </Text>
            <Text style={{ fontSize: 14, textAlign: 'center', marginBottom: 8 }}>
            Location: {quoteInfo.projectAddress}
          </Text>
            <Text style={{ fontSize: 14, fontWeight: 'bold', textAlign: 'center' }}>
            Quote #: {quoteInfo.quoteNumber}
          </Text>
          </View>
          
          {/* Company Info at Bottom */}
          <View style={{ position: 'absolute', bottom: 40, left: 0, right: 0 }}>
            <Text style={{ fontSize: 18, fontWeight: 'bold', textAlign: 'center', marginBottom: 5 }}>
            {displayName}
          </Text>
            <Text style={{ fontSize: 12, textAlign: 'center', marginBottom: 3 }}>
            {companyInfo.phone} | {companyInfo.email}
          </Text>
            <Text style={{ fontSize: 12, textAlign: 'center', marginBottom: 3 }}>
            {companyInfo.address}, {companyInfo.city}
          </Text>
            <Text style={{ fontSize: 12, textAlign: 'center' }}>
            {companyInfo.website}
          </Text>
          </View>
        </View>
      </Page>

      {showCapabilityStatement && (
      <Page size="LETTER" style={styles.page}>
        <Image
          src={capabilitySrc}
          style={{ width: '100%', height: '100%', objectFit: 'contain' }}
        />
      </Page>
      )}

      <Page size="LETTER" style={styles.page}>
        <View style={styles.header}>
          <View style={styles.leftSide}>
            <View style={styles.logoAndCompany}>
              {logoSrc ? <Image src={logoSrc} style={[styles.logo, { width: 120, height: 120 }]} /> : null}
              <View style={{ marginLeft: logoSrc ? 15 : 0 }}>
                <Text style={styles.companyName}>{displayName}</Text>
                <Text style={styles.companyDetails}>{companyInfo.address}</Text>
                <Text style={styles.companyDetails}>{companyInfo.city}</Text>
                <Text style={styles.companyDetails}>Phone: {companyInfo.phone}</Text>
                <Text style={styles.companyDetails}>Email: {companyInfo.email}</Text>
                <Text style={styles.companyDetails}>Website: {companyInfo.website}</Text>
              </View>
            </View>
          </View>
          <View style={styles.rightSide}>
            <View style={styles.quoteInfoBelow}>
            <Text style={styles.quoteTitle}>QUOTE #{quoteInfo.quoteNumber}</Text>
            <Text style={styles.quoteDate}>Date: {quoteInfo.date}</Text>
            <Text style={styles.quoteDetails}>Valid Until: {quoteInfo.validUntil}</Text>
            </View>
          </View>
        </View>

        {/* Client and Project Information on same horizontal line */}
        <View style={styles.infoGrid}>
          <View style={styles.infoColumn}>
          <Text style={styles.sectionTitle}>Client Information</Text>
          <Text style={styles.clientText}>{clientInfo.name}</Text>
          <Text style={styles.clientText}>{clientInfo.company}</Text>
          <Text style={styles.clientText}>{clientInfo.address}</Text>
          <Text style={styles.clientText}>{clientInfo.email}</Text>
          <Text style={styles.clientText}>{clientInfo.phone}</Text>
        </View>
          <View style={styles.infoColumn}>
          <Text style={styles.sectionTitle}>Project Information</Text>
          <Text style={styles.projectText}>Project: {quoteInfo.projectName}</Text>
          <Text style={styles.projectText}>Address: {quoteInfo.projectAddress}</Text>
          {proposal ? (
            <ProposalFactLines facts={proposal.projectFacts} textStyle={styles.projectText} />
          ) : isPressureWashingJob(formData) ? (
            <>
              <Text style={styles.projectText}>Service: Pressure Washing</Text>
              <Text style={styles.projectText}>{getPressureWashingLineTitle(formData)}</Text>
              {formData.needsChimneyWash && (formData.chimneyCount || 0) > 0 ? (
                <Text style={styles.projectText}>
                  Chimneys: {(formData.chimneyCount || 0).toLocaleString()}
                </Text>
              ) : null}
            </>
          ) : (
            <>
          <Text style={styles.projectText}>Type: {getProjectTypeDisplay(formData.projectType)}</Text>
          {formData.projectType === 'assisted_living' ? (
            <Text style={styles.projectText}>Bed/Bath Units: {(formData.numberOfBedBaths || 0).toLocaleString()} units</Text>
          ) : formData.projectType !== 'building_shell' &&
            formData.projectType === 'truck_stop' &&
            formData.truckStopIncludesFastFood &&
            (formData.truckStopFastFoodSquareFootage ?? 0) > 0 ? (
            <>
              <Text style={styles.projectText}>
                Truck stop facility: {(formData.squareFootage || 0).toLocaleString()} sq ft
              </Text>
              <Text style={styles.projectText}>
                Fast food / QSR: {(formData.truckStopFastFoodSquareFootage || 0).toLocaleString()} sq ft
              </Text>
            </>
          ) : formData.projectType !== 'building_shell' ? (
            formData.hasVCT && floorSplit.vct > 0 ? (
              <>
                <Text style={styles.projectText}>Building: {(formData.squareFootage || 0).toLocaleString()} sq ft</Text>
                <Text style={styles.projectText}>Principal cleaning: {floorSplit.principal.toLocaleString()} sq ft</Text>
                <Text style={styles.projectText}>VCT strip/wax: {floorSplit.vct.toLocaleString()} sq ft</Text>
              </>
            ) : (
              <Text style={styles.projectText}>Square Footage: {(formData.squareFootage || 0).toLocaleString()} sq ft</Text>
            )
          ) : null}
          <Text style={styles.projectText}>Cleaning Type: {getCleaningTypeDisplay(formData.cleaningType)}</Text>
            </>
          )}
          </View>
        </View>

        {/* Service Details Table */}
        <View style={[styles.section, { marginTop: 20 }]}>
          <Text style={styles.sectionTitle}>Service Details</Text>
          
          <View style={styles.table}>
            {/* Table Header */}
            <View style={styles.tableHeader}>
              <View style={styles.descriptionCell}>
                <Text style={[styles.tableCell, { fontWeight: 'bold' }]}>Description</Text>
              </View>
              <View style={styles.amountCell}>
                <Text style={[styles.tableCell, { fontWeight: 'bold', textAlign: 'right' }]}>Amount</Text>
            </View>
          </View>

            {proposal ? (
              <ProposalLineItemRows
                items={proposal.lineItems}
                rowStyle={styles.tableRow}
                descriptionCellStyle={styles.descriptionCell}
                amountCellStyle={styles.amountCell}
                titleStyle={[styles.tableCell, { fontWeight: 'bold' }]}
                captionStyle={[styles.tableCell, { fontSize: 8, paddingTop: 0 }]}
                amountStyle={[styles.tableCell, { textAlign: 'right', fontWeight: 'bold' }]}
              />
            ) : (
            <>
            {/* Main Cleaning Service Row */}
            <View style={styles.tableRow}>
              <View style={styles.descriptionCell}>
                {isPressureWashingJob(formData) ? (
                  <>
                    <Text style={[styles.tableCell, { fontWeight: 'bold' }]}>
                      {getPressureWashingLineTitle(formData)}
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8 }]}>
                      {getScopeOfWork(formData).replace('Includes all necessary equipment, supplies, labor, and travel expenses.', '')}
                    </Text>
                  </>
                ) : formData.projectType === 'building_shell' ? (
                  <>
                    <Text style={[styles.tableCell, { fontWeight: 'bold' }]}>
                      {getCleaningTypeDisplay(formData.cleaningType)} - Building Shell Structural Cleanup
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 9, marginTop: 3 }]}>
                      Base Structural Cleanup Service (Fixed Fee)
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8, marginTop: 2 }]}>
                      Includes: Removal of construction debris, concrete dust, and residue from exposed structural elements. 
                      Cleaning of exposed concrete floors, walls, beams, columns, and mechanical systems. 
                      Removal of construction adhesive, paint splatters, and construction markings. 
                      Preparation of building shell for tenant build-out.
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8, fontStyle: 'italic', marginTop: 2, color: '#666666' }]}>
                      Note: Building shell pricing is based on structural cleanup scope, not square footage. 
                      Additional services (windows, pressure washing) are itemized separately below.
                    </Text>
                  </>
                ) : formData.projectType === 'assisted_living' ? (
                  <>
                    <Text style={[styles.tableCell, { fontWeight: 'bold' }]}>
                      {getCleaningTypeDisplay(formData.cleaningType)} - Assisted Living Facility
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 9, marginTop: 3 }]}>
                      {formData.numberOfBedBaths || 0} Bed/Bath Units + Facility Common Areas
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8, marginTop: 2 }]}>
                      Includes: Deep cleaning and sanitization of {formData.numberOfBedBaths || 0} resident bed/bath units. 
                      Professional cleaning of cafeteria, dining areas, laundry rooms, and utility areas. 
                      Sanitization of all common areas, lounges, activity rooms, and administrative offices. 
                      Healthcare-grade cleaning standards with hospital-grade disinfectants.
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8, fontStyle: 'italic', marginTop: 2, color: '#666666' }]}>
                      Note: Pricing based on number of bed/bath units plus base facility fee for common areas. 
                      Window cleaning is itemized separately below.
                    </Text>
                  </>
                ) : formData.projectType === 'grocery_store' ? (
                  <>
                    <Text style={[styles.tableCell, { fontWeight: 'bold' }]}>
                      {getCleaningTypeDisplay(formData.cleaningType)} — Organic Grocery Store (
                      {(formData.squareFootage || 0).toLocaleString()} sq ft)
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8, marginTop: 2 }]}>
                      Post-construction final clean for natural/organic grocery (e.g. Sprouts): produce and wet racks,
                      deli/bakery/meat counters, bulk bins, vitamin aisle, refrigerated cases, checkout, and back-of-house.
                      Full final-cleaning scope below.
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8, marginTop: 6 }]}>
                      {getScopeOfWork(formData).replace('Includes all necessary equipment, supplies, labor, and travel expenses.', '')}
                    </Text>
                  </>
                ) : truckStopSplit ? (
                  <>
                    <Text style={[styles.tableCell, { fontWeight: 'bold' }]}>
                      {getCleaningTypeDisplay(formData.cleaningType)} — Truck stop facility (
                      {(formData.squareFootage || 0).toLocaleString()} sq ft)
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8, marginTop: 2 }]}>
                      C-store, fuel plaza, showers, laundry, driver lounge, and common areas. Full scope of work below.
                    </Text>
                    <Text style={[styles.tableCell, { fontWeight: 'bold', marginTop: 8 }]}>
                      {getCleaningTypeDisplay(formData.cleaningType)} — Fast food / QSR (
                      {(formData.truckStopFastFoodSquareFootage || 0).toLocaleString()} sq ft)
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8, marginTop: 2 }]}>
                      QSR kitchen line (exterior surfaces), dining, and condiment zones per commercial food-service cleaning scope.
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8, marginTop: 6 }]}>
                      {getScopeOfWork(formData).replace('Includes all necessary equipment, supplies, labor, and travel expenses.', '')}
                    </Text>
                  </>
                ) : (
                  <>
                    <Text style={[styles.tableCell, { fontWeight: 'bold' }]}>
                      {getCleaningTypeDisplay(formData.cleaningType)} - {formData.hasVCT && floorSplit.vct > 0
                        ? `${floorSplit.principal.toLocaleString()} sq ft principal + ${floorSplit.vct.toLocaleString()} sq ft VCT`
                        : `${formData.squareFootage.toLocaleString()} sq ft`}
                    </Text>
                    <Text style={[styles.tableCell, { fontSize: 8 }]}>
                      {getScopeOfWork(formData).replace('Includes all necessary equipment, supplies, labor, and travel expenses.', '')}
                    </Text>
                  </>
                )}
              </View>
              <View style={styles.amountCell}>
                {truckStopSplit ? (
                  <>
                    <Text style={[styles.tableCell, { textAlign: 'right', fontWeight: 'bold' }]}>
                      {formatCurrency(truckStopSplit.facility)}
                    </Text>
                    <Text style={[styles.tableCell, { textAlign: 'right', fontWeight: 'bold', marginTop: 8 }]}>
                      {formatCurrency(truckStopSplit.fastFood)}
                    </Text>
                  </>
                ) : (
                  <Text style={[styles.tableCell, { textAlign: 'right', fontWeight: 'bold' }]}>
                    {formatCurrency(subtotalForPrimaryService)}
                  </Text>
                )}
              </View>
            </View>

            {windowQuoteShare > 0 && (
              <View style={styles.tableRow}>
                <View style={styles.descriptionCell}>
                  <Text style={[styles.tableCell, { fontWeight: 'bold' }]}>Window cleaning services</Text>
                  <Text style={[styles.tableCell, { fontSize: 8, marginTop: 2 }]}>
                    {(formData.numberOfWindows || 0).toLocaleString()} standard,{' '}
                    {(formData.numberOfLargeWindows || 0).toLocaleString()} large,{' '}
                    {(formData.numberOfHighAccessWindows || 0).toLocaleString()} high-access windows
                  </Text>
                </View>
                <View style={styles.amountCell}>
                  <Text style={[styles.tableCell, { textAlign: 'right', fontWeight: 'bold' }]}>
                    {formatCurrency(windowQuoteShare)}
                  </Text>
                </View>
              </View>
            )}
            </>
            )}

            {/* Includes Statement Row */}
            <View style={[styles.tableRow, { borderTop: 'none', marginTop: 10 }]}>
              <View style={styles.descriptionCell}>
                <Text style={[styles.tableCell, { fontSize: 8, fontStyle: 'italic', textAlign: 'center' }]}>
                  {proposal
                    ? proposal.pricingNote
                    : isPressureWashingJob(formData)
                    ? 'Includes labor, equipment, chemicals as specified, rinse, and travel as quoted. Washable surface only — not lot size or interior cleaning.'
                    : 'Includes all necessary equipment, supplies, labor, and travel expenses.'}
                </Text>
              </View>
              <View style={styles.amountCell}></View>
            </View>

            {/* Subtotal Row */}
            <View style={styles.tableRow}>
              <View style={styles.descriptionCell}>
                <Text style={[styles.tableCell, { fontWeight: 'bold' }]}>Subtotal</Text>
              </View>
              <View style={styles.amountCell}>
                <Text style={[styles.tableCell, { textAlign: 'right', fontWeight: 'bold' }]}>
                  {formatCurrency(subtotal)}
                </Text>
              </View>
            </View>

                        {/* Sales Tax Row */}
            <View style={styles.tableRow}>
              <View style={styles.descriptionCell}>
                <Text style={[styles.tableCell, { fontWeight: 'bold' }]}>Sales Tax ({formatSalesTaxPercent(taxRate)})</Text>
              </View>
              <View style={styles.amountCell}>
                <Text style={[styles.tableCell, { textAlign: 'right', fontWeight: 'bold' }]}>
                  {formatCurrency(salesTax)}
                </Text>
              </View>
            </View>

            {/* Total Row */}
            <View style={styles.tableRow}>
              <View style={styles.descriptionCell}>
                <Text style={[styles.tableCell, { fontWeight: 'bold', fontSize: 12 }]}>TOTAL</Text>
              </View>
              <View style={styles.amountCell}>
                <Text style={[styles.tableCell, { textAlign: 'right', fontWeight: 'bold', fontSize: 12 }]}>
                  {formatCurrency(finalTotal)}
                </Text>
              </View>
            </View>
        </View>
        </View>

        {proposal && (
          <>
            {([
              ['Scope of Work', proposal.scopeOfWork],
              ['Included', proposal.included],
              [proposal.excludedTitle, proposal.excluded],
              ['Assumptions', proposal.assumptions],
            ] as const).map(([title, lines]) => (
              <ProposalTextSection
                key={title}
                title={title}
                lines={[...lines]}
                sectionStyle={[styles.section, { marginTop: 4, marginBottom: 0, paddingVertical: 4 }]}
                titleStyle={styles.sectionTitle}
                lineStyle={[styles.termsText, { fontSize: 9, lineHeight: 1.35, marginTop: 2 }]}
              />
            ))}
          </>
        )}

        {notes ? (
          <View style={[styles.section, { marginTop: 8 }]} wrap={false}>
            <Text style={styles.sectionTitle}>Notes</Text>
            {notes
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line, index) => (
                <Text key={index} style={[styles.termsText, { fontSize: 9, lineHeight: 1.35, marginTop: 2 }]}>
                  {line}
                </Text>
              ))}
          </View>
        ) : null}

        {/* Terms, acceptance, and the closing line move together so none of them is left on a page by itself. */}
        <View wrap={false}>
          <View style={[styles.section, { marginTop: 16 }]}>
            <Text style={styles.sectionTitle}>Terms & Conditions</Text>
            {(quoteInfo.terms || '')
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean)
              .map((line, index) => (
                <Text key={index} style={[styles.termsText, { fontSize: 8, lineHeight: 1.35, marginTop: 2 }]}>
                  {line}
                </Text>
              ))}
          </View>

          <View style={styles.signatureSection}>
            <View style={styles.signatureBox}>
              <Text style={styles.signatureTitle}>Acceptance</Text>
              <View style={styles.signatureLine}></View>
              <Text style={styles.signatureLabel}>Client Signature</Text>
              <View style={styles.signatureLine}></View>
              <Text style={styles.signatureLabel}>Date</Text>
            </View>

            <View style={styles.signatureBox}>
              <Text style={styles.signatureTitle}>Provider</Text>
              <View style={styles.signatureLine}></View>
              <Text style={styles.signatureLabel}>Authorized Signature</Text>
              <View style={styles.signatureLine}></View>
              <Text style={styles.signatureLabel}>Date</Text>
            </View>
          </View>

          <View style={{ marginTop: 16, alignItems: 'center' }}>
            <Text style={{ fontSize: 10, textAlign: 'center', marginBottom: 5 }}>
              Thank you for your business! | {displayName} | {companyInfo.phone} | {companyInfo.email}
            </Text>
            <Text style={{ fontSize: 9, textAlign: 'center', fontStyle: 'italic', color: '#666666' }}>
              All prices include our standard supplies, equipment, labor, and service fees for professional-grade cleaning.
            </Text>
            <DocumentAttribution />
          </View>
        </View>
      </Page>
    </Document>
  );
};

export default QuotePDF;
