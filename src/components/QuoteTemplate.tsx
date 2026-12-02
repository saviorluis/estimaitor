'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { EstimateData, FormData } from '@/lib/types';
import {
  formatDate,
  formatCurrency,
  generateQuoteNumber,
  getQuoteCounter,
  incrementQuoteCounter,
  getAdjustedQuotePreTaxSubtotal,
  formatProjectAddress,
  getQuoteDocumentAmounts,
  isQuoteBelowCost,
  clampQuoteAdjustmentPercent,
  QUOTE_ADJUSTMENT_MIN_PERCENT,
  QUOTE_ADJUSTMENT_MAX_PERCENT,
} from '@/lib/utils';
import { pdf } from '@react-pdf/renderer';
import JSZip from 'jszip';
import { saveAs } from 'file-saver';
import QuotePDF from './QuotePDF';
import WorkOrderPDF from './WorkOrderPDF';
import PurchaseOrderPDF from './PurchaseOrderPDF';
import InvoicePDF from './InvoicePDF';
import ChangeOrderPDF from './ChangeOrderPDF'; // Added import for ChangeOrderPDF
import WorkOrderPDFSpanish from './WorkOrderPDFSpanish';
import { SCOPE_OF_WORK } from '@/lib/constants';
import {
  isPressureWashingJob,
  PRESSURE_WASHING_INVOICE_PAYMENT_TERMS,
  PRESSURE_WASHING_QUOTE_NOTES,
  PRESSURE_WASHING_QUOTE_TERMS,
} from '@/lib/pressureWashDocs';
import { useCompanySettings } from '@/contexts/CompanySettingsContext';
import { COMPANY_SETUP_INCOMPLETE_MESSAGE, getLogoSrc, isUsableImageSrc } from '@/lib/companySettings';
import {
  buildProposal,
  formatProposalTerms,
  resolveServiceType,
  type DocumentKind,
} from '@/lib/proposals';
import ProposalSummary from './proposal/ProposalSummary';

const CompanyLogo = ({ src, className = "" }: { src: string; className?: string }) => {
  if (!isUsableImageSrc(src)) {
    return (
      <div className={`flex items-center justify-center text-center text-xs text-gray-400 px-2 ${className}`}>
        No logo uploaded
      </div>
    );
  }
  return (
    <div className={`flex items-center justify-center ${className}`}>
      <img 
        src={src} 
        alt="Company logo"
        className="w-full h-full object-contain"
        style={{ maxWidth: '100%', maxHeight: '100%' }}
      />
    </div>
  );
};

interface CompanyInfo {
  name: string;
  address: string;
  city: string;
  phone: string;
  email: string;
  website: string;
  logoSrc?: string;
  capabilityStatementSrc?: string;
}

interface QuoteTemplateProps {
  estimateData: EstimateData;
  formData: FormData;
}

// Default terms and conditions
const DEFAULT_CLEANING_TERMS = `1. Payment Terms: Net 15 - Payment due within 15 days of completion.
2. Cancellation Policy: 48-hour notice required for cancellation or rescheduling.
3. Scope: This quote covers only the services explicitly described.
4. Additional Services: Any services not specified will be quoted separately.
5. Access: Client must provide necessary access to the property.
6. Utilities: Working electricity and water must be available on-site.
7. Quote Validity: This quote is valid for 30 days from the date issued.
8. Reschedule/Site Access Policy: If reschedule is required due to site not being ready or poor planning on client's end, a minimum fee of $250 will be charged for the return trip.`;

const LEGACY_PACKAGE_DOCUMENTS: DocumentKind[] = ['quote', 'work_order', 'work_order_es', 'purchase_order', 'invoice', 'change_order'];
const PRESSURE_WASHING_PACKAGE_DOCUMENTS: DocumentKind[] = ['quote', 'work_order', 'purchase_order', 'invoice'];

function getDefaultQuoteText(job: FormData, estimate: EstimateData) {
  const proposalDefaults = estimate ? buildProposal(job, estimate) : null;
  if (proposalDefaults) {
    const extra = (job.quoteNotes || '').trim();
    return {
      notes: [proposalDefaults.quoteNotes, extra].filter(Boolean).join('\n\n'),
      terms: formatProposalTerms(proposalDefaults.terms),
    };
  }
  if (isPressureWashingJob(job)) {
    return { notes: PRESSURE_WASHING_QUOTE_NOTES, terms: PRESSURE_WASHING_QUOTE_TERMS };
  }
  return {
    notes: 'This quote includes all labor, materials, equipment, and supplies needed to complete the specified cleaning services.',
    terms: DEFAULT_CLEANING_TERMS,
  };
}

const QuoteTemplate: React.FC<QuoteTemplateProps> = ({ estimateData, formData }) => {
  const { settings, documentCompanyInfo } = useCompanySettings();
  // State for custom markup percentage
  const [markupPercentage, setMarkupPercentage] = useState<number>(0);
  // State for quote counter
  const [quoteCounter, setQuoteCounter] = useState<number>(() => getQuoteCounter());
  // Remove the showCoverPage state since it's always true for quotes

  // Company information — settings supply defaults; quote edits stay local to this quote
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo>(() => documentCompanyInfo);

  // State to track if company info is being edited
  const [editingCompanyInfo, setEditingCompanyInfo] = useState(false);

  // Client information state - initialize from localStorage if available
  const [clientInfo, setClientInfo] = useState(() => {
    const emptyClient = { name: '', company: '', address: '', email: '', phone: '' };
    if (formData.isProspectDraft) {
      return {
        name: (formData.clientName || '').trim(),
        company: '',
        address: formatProjectAddress(formData),
        email: (formData.clientEmail || '').trim(),
        phone: (formData.clientPhone || '').trim(),
      };
    }
    let saved = emptyClient;
    if (typeof window !== 'undefined') {
      const savedClientInfo = localStorage.getItem('quoteClientInfo');
      if (savedClientInfo) saved = { ...emptyClient, ...JSON.parse(savedClientInfo) };
    }
    const estimatorClientName = (formData.clientName || '').trim();
    if (!estimatorClientName) return saved;
    // Saved details belong to whichever client was quoted last; don't carry them onto a different client.
    if (estimatorClientName !== (saved.name || '').trim()) return { ...emptyClient, name: estimatorClientName };
    return saved;
  });

  // Quote information state
  const [quoteInfo, setQuoteInfo] = useState(() => ({
    quoteNumber: generateQuoteNumber(),
    date: formatDate(new Date()),
    validUntil: formatDate(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)), // 30 days from now
    projectName: formData.projectName || '',
    projectAddress: formatProjectAddress(formData),
    ...getDefaultQuoteText(formData, estimateData),
    total: 0 // Initialize total
  }));

  // Notes and terms are per-service; reseed them when a recalculation switches the service.
  const serviceType = resolveServiceType(formData);
  const lastServiceType = useRef(serviceType);
  useEffect(() => {
    if (lastServiceType.current === serviceType) return;
    lastServiceType.current = serviceType;
    setQuoteInfo((prev) => ({ ...prev, ...getDefaultQuoteText(formData, estimateData) }));
  }, [serviceType, formData, estimateData]);

  // Update total when estimate changes
  useEffect(() => {
    if (!estimateData) return;
    setQuoteInfo(prev => ({
      ...prev,
      total: estimateData.totalPrice
    }));
  }, [estimateData?.totalPrice]);

  useEffect(() => {
    if (!formData?.projectName) return;
    setQuoteInfo((prev) => (prev.projectName ? prev : { ...prev, projectName: formData.projectName || '' }));
  }, [formData?.projectName]);

  const estimatorProjectAddress = formatProjectAddress(formData);
  const lastEstimatorProjectAddress = useRef(estimatorProjectAddress);
  useEffect(() => {
    const previous = lastEstimatorProjectAddress.current;
    lastEstimatorProjectAddress.current = estimatorProjectAddress;
    setQuoteInfo((prev) => {
      const current = prev.projectAddress.trim();
      if (current && current !== previous) return prev;
      return { ...prev, projectAddress: estimatorProjectAddress };
    });
  }, [estimatorProjectAddress]);

  useEffect(() => {
    setCompanyInfo(documentCompanyInfo);
  }, [documentCompanyInfo]);

  // Handle company information changes
  const handleCompanyChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const updatedCompanyInfo = {
      ...companyInfo,
      [name]: value
    };
    setCompanyInfo(updatedCompanyInfo);
  };

  const pdfCompanyInfo = {
    ...companyInfo,
    logoSrc: getLogoSrc(settings),
    capabilityStatementSrc: settings.capabilityStatementDataUrl || undefined,
  };

  // Handle client information changes
  const handleClientChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const updatedClientInfo = {
      ...clientInfo,
      [name]: value
    };
    setClientInfo(updatedClientInfo);
    
    // Save to localStorage
    if (typeof window !== 'undefined') {
      localStorage.setItem('quoteClientInfo', JSON.stringify(updatedClientInfo));
    }
  };

  // Handle quote information changes
  const handleQuoteChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setQuoteInfo(prev => ({ ...prev, [name]: value }));
  };

  // Handle markup percentage change
  const handleMarkupChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newValue = clampQuoteAdjustmentPercent(parseFloat(e.target.value));
    setMarkupPercentage(newValue);
    
    // Save to localStorage
    if (typeof window !== 'undefined') {
      localStorage.setItem('quoteMarkupPercentage', newValue.toString());
    }
  };

  // Handle quote counter increment
  const handleIncrementCounter = () => {
    const newCounter = incrementQuoteCounter();
    setQuoteCounter(newCounter);
    // Update the quote number in the quoteInfo state
    setQuoteInfo(prev => ({
      ...prev,
      quoteNumber: `${settings.quotePrefix || 'Q'}-${new Date().getFullYear()}-${newCounter}`
    }));
  };

  const getPreTaxTotalForQuotePdf = (): number => {
    if (!estimateData) return 0;
    return getAdjustedQuotePreTaxSubtotal(estimateData, markupPercentage);
  };
  const quoteAmounts = getQuoteDocumentAmounts(formData, estimateData, getPreTaxTotalForQuotePdf());
  const proposal = useMemo(
    () =>
      estimateData
        ? buildProposal(formData, estimateData, {
            preTaxSubtotal: getAdjustedQuotePreTaxSubtotal(estimateData, markupPercentage),
          })
        : null,
    [formData, estimateData, markupPercentage]
  );
  const shownAmounts = proposal?.amounts
    ? { subtotal: proposal.amounts.subtotal, finalTotal: proposal.amounts.total }
    : quoteAmounts;
  const packageDocuments: DocumentKind[] = proposal
    ? proposal.documents
    : isPressureWashingJob(formData)
    ? PRESSURE_WASHING_PACKAGE_DOCUMENTS
    : LEGACY_PACKAGE_DOCUMENTS;

  const changeOrderFileName = `${quoteInfo.projectName || 'Project'} Change Order.pdf`;
  const renderChangeOrderPdf = () => (
    <ChangeOrderPDF
      formData={formData}
      companyInfo={pdfCompanyInfo}
      clientInfo={clientInfo}
      changeOrderInfo={{
        orderNumber: quoteInfo.quoteNumber,
        date: proposal ? quoteInfo.date : formatDate(new Date()),
        projectName: quoteInfo.projectName,
        projectAddress: quoteInfo.projectAddress,
      }}
    />
  );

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
      case 'truck_stop': return 'Truck Stop';
      case 'luxury_garage': return 'Luxury Garage';
      default: return type.charAt(0).toUpperCase() + type.slice(1).replace('_', ' ');
    }
  };

  // Handle print function - add a slight delay to ensure styles are applied
  const handlePrint = () => {
    setTimeout(() => {
      window.print();
    }, 100);
  };

  // Preview quote in new tab without downloading
  const handlePreviewQuote = async () => {
    console.log('Preview quote button clicked');
    try {
      console.log('Creating PDF blob for preview...');
      
      const blob = await pdf(
        <QuotePDF 
          estimateData={estimateData} 
          formData={formData} 
          companyInfo={pdfCompanyInfo}
          clientInfo={clientInfo}
          quoteInfo={quoteInfo}
          preTaxSubtotal={getPreTaxTotalForQuotePdf()}
          proposal={proposal}
        />
      ).toBlob();
      
      console.log('PDF blob created successfully for preview');

      // Create a URL for the blob and open in new tab
      const url = URL.createObjectURL(blob);
      console.log('Opening PDF preview in new tab:', url);
      
      // Open PDF in new tab for preview
      window.open(url, '_blank');
      
      // Clean up the URL object after a delay to ensure it loads
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      console.log('PDF preview opened successfully');
    } catch (error) {
      console.error('Error generating PDF preview:', error);
      alert('There was an error generating the PDF preview. Please try again.');
    }
  };

  const handlePreviewChangeOrder = async () => {
    if (!proposal) return;
    try {
      const blob = await pdf(renderChangeOrderPdf()).toBlob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (error) {
      console.error('Error generating change order preview:', error);
      alert('There was an error generating the change order preview. Please try again.');
    }
  };

  const handleDownloadChangeOrder = async () => {
    if (!proposal) return;
    try {
      const blob = await pdf(renderChangeOrderPdf()).toBlob();
      saveAs(blob, changeOrderFileName);
    } catch (error) {
      console.error('Error generating change order:', error);
      alert('There was an error generating the change order. Please try again.');
    }
  };

  // Direct PDF download using react-pdf
  const handlePDFDownload = async () => {
    console.log('PDF download button clicked');
    try {
      // Create a blob from the PDF document
      console.log('Creating PDF blob...');
      
      const blob = await pdf(
        <QuotePDF 
          estimateData={estimateData} 
          formData={formData} 
          companyInfo={pdfCompanyInfo}
          clientInfo={clientInfo}
          quoteInfo={quoteInfo}
          preTaxSubtotal={getPreTaxTotalForQuotePdf()}
          proposal={proposal}
        />
      ).toBlob();
      
      console.log('PDF blob created successfully');

      // Create a URL for the blob
      const url = URL.createObjectURL(blob);
      console.log('Created URL for blob:', url);
      
      // Generate filename based on project name and location
      const projectName = quoteInfo.projectName.trim() || 'Quote';
      const projectLocation = quoteInfo.projectAddress.trim() || '';
      const fileName = projectName && projectLocation 
        ? `${projectName} ${projectLocation} Quote.pdf`
        : `Quote-${quoteInfo.quoteNumber}.pdf`;
      
      // Create a temporary link element
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      
      // Append to the document, click it, and remove it
      document.body.appendChild(link);
      console.log('Clicking download link...');
      link.click();
      document.body.removeChild(link);
      
      // Clean up the URL object
      setTimeout(() => URL.revokeObjectURL(url), 100);
      console.log('PDF download process completed');
    } catch (error) {
      console.error('Error generating PDF:', error);
      alert('There was an error generating the PDF. Falling back to print dialog.');
      // Fallback to print dialog if PDF generation fails
      handlePrint();
    }
  };

  // Handle ZIP package download
  const handlePackageDownload = async () => {
    try {
      const zip = new JSZip();
      
      // Extract just the number from quote number (e.g., "123" from "Q-2025-123")
      const quoteNumberParts = quoteInfo.quoteNumber.split('-');
      const quoteNumberOnly = quoteNumberParts[quoteNumberParts.length - 1] || quoteInfo.quoteNumber;

      // Create adjusted estimate data with the EXACT same calculation as the browser preview
      const preTaxPdf = getPreTaxTotalForQuotePdf();

      const projectLabel = quoteInfo.projectName || 'Project';
      const includes = (kind: DocumentKind) => packageDocuments.includes(kind);

      if (includes('quote')) {
        const quoteBlob = await pdf(
          <QuotePDF
            estimateData={estimateData}
            formData={formData}
            companyInfo={pdfCompanyInfo}
            clientInfo={clientInfo}
            quoteInfo={quoteInfo}
            preTaxSubtotal={preTaxPdf}
            proposal={proposal}
          />
        ).toBlob();
        zip.file("quote.pdf", quoteBlob);
      }

      if (includes('work_order')) {
        const workOrderBlob = await pdf(
          <WorkOrderPDF
            estimateData={estimateData}
            formData={formData}
            companyInfo={pdfCompanyInfo}
            quoteInfo={quoteInfo}
            proposal={proposal}
          />
        ).toBlob();
        zip.file(`${projectLabel} Work Order.pdf`, workOrderBlob);
      }

      if (includes('work_order_es')) {
        const workOrderSpanishBlob = await pdf(
          <WorkOrderPDFSpanish
            estimateData={estimateData}
            formData={formData}
            companyInfo={pdfCompanyInfo}
            quoteInfo={quoteInfo}
            proposal={proposal}
          />
        ).toBlob();
        zip.file(`${projectLabel} Work Order Spanish.pdf`, workOrderSpanishBlob);
      }

      if (includes('purchase_order')) {
        const purchaseOrderBlob = await pdf(
          <PurchaseOrderPDF
            estimateData={estimateData}
            formData={formData}
            companyInfo={pdfCompanyInfo}
            quoteInfo={quoteInfo}
            proposal={proposal}
          />
        ).toBlob();
        zip.file(`${projectLabel} Purchase Order.pdf`, purchaseOrderBlob);
      }

      if (includes('invoice')) {
        const invoiceInfo = {
          invoiceNumber: quoteInfo.quoteNumber,
          date: formatDate(new Date()),
          dueDate: formatDate(new Date(Date.now() + 15 * 24 * 60 * 60 * 1000)), // 15 days from now
          paymentTerms: proposal
            ? proposal.invoicePaymentTerms
            : isPressureWashingJob(formData)
            ? PRESSURE_WASHING_INVOICE_PAYMENT_TERMS
            : "Net 15 - Payment due within 15 days of invoice date. A late payment fee of 10% of the total invoice amount will be added if payment is not received by the due date.",
        };

        const invoiceBlob = await pdf(
          <InvoicePDF
            estimateData={estimateData}
            formData={formData}
            companyInfo={pdfCompanyInfo}
            quoteInfo={quoteInfo}
            invoiceInfo={invoiceInfo}
            clientInfo={clientInfo}
            preTaxSubtotal={preTaxPdf}
            proposal={proposal}
          />
        ).toBlob();
        zip.file(`${quoteNumberOnly} ${projectLabel} Invoice.pdf`, invoiceBlob);
      }

      if (includes('change_order')) {
        const changeOrderBlob = await pdf(renderChangeOrderPdf()).toBlob();
        zip.file(changeOrderFileName, changeOrderBlob);
      }

      // Generate and save the zip file
      const content = await zip.generateAsync({ type: "blob" });
      // Extract city and state from the project address
      const addressParts = quoteInfo.projectAddress.split(',').map(part => part.trim());
      const city = addressParts[addressParts.length - 2] || '';
      const state = addressParts[addressParts.length - 1] || '';
      
      // Create filename: project name + quote number (without year) + city, state
      const projectName = quoteInfo.projectName.trim() || 'Project';
      const usesEstimatorAddress =
        Boolean(formData.projectCity?.trim() && formData.projectState?.trim()) &&
        quoteInfo.projectAddress.trim() === formatProjectAddress(formData);
      const cityState = usesEstimatorAddress
        ? `${formData.projectCity!.trim()}, ${formData.projectState!.trim()}`
        : city && state ? `${city}, ${state}` : (quoteInfo.projectAddress.trim() || 'Location');
      const fileName = `${projectName} ${quoteNumberOnly} ${cityState}.zip`;
      saveAs(content, fileName);

      // Increment the quote counter after successful generation
      handleIncrementCounter();
    } catch (error) {
      console.error('Error generating package:', error);
      alert('Error generating document package. Please try again.');
    }
  };

  useEffect(() => {
    // Add a class to the body when component mounts for print-specific CSS
    document.body.classList.add('quote-print-ready');
    
    // Remove it when component unmounts
    return () => {
      document.body.classList.remove('quote-print-ready');
    };
  }, []);

  if (!estimateData || !formData) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="text-center">
          <p className="text-xl text-gray-600">Loading quote data...</p>
          <p className="text-sm text-gray-500 mt-2">Please wait while we prepare your quote.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white p-8 rounded-lg shadow-lg max-w-4xl mx-auto my-8 print:shadow-none print:p-0 print:my-0 print:max-w-none">
      {/* Header with action buttons */}
      <div className="flex justify-center items-center mb-8 print:hidden">
        <div className="flex flex-wrap justify-center gap-3">
          <button
            onClick={handlePreviewQuote}
            className="bg-purple-600 text-white px-6 py-3 rounded-lg hover:bg-purple-700 transition-colors font-medium shadow-sm"
          >
            Preview Quote
          </button>
          {proposal && (
            <>
              <button
                type="button"
                onClick={handlePreviewChangeOrder}
                className="bg-purple-600 text-white px-6 py-3 rounded-lg hover:bg-purple-700 transition-colors font-medium shadow-sm"
              >
                Preview Change Order
              </button>
              <button
                type="button"
                onClick={handleDownloadChangeOrder}
                className="bg-blue-600 text-white px-6 py-3 rounded-lg hover:bg-blue-700 transition-colors font-medium shadow-sm"
              >
                Download Change Order
              </button>
            </>
          )}
          <button
            onClick={handlePDFDownload}
            className="bg-blue-600 text-white px-6 py-3 rounded-lg hover:bg-blue-700 transition-colors font-medium shadow-sm"
          >
            Download PDF
          </button>
          <button
            onClick={handlePackageDownload}
            className="bg-green-700 text-white px-6 py-3 rounded-lg hover:bg-green-800 transition-colors font-medium shadow-sm"
          >
            {isPressureWashingJob(formData) ? 'Download Package (Quote, WO, PO, Invoice)' : 'Download Package'}
          </button>
        </div>
      </div>

      {/* Your Company Information - Hidden when printing */}
      <div className="mb-6 print:hidden">
        <div className="flex justify-between items-center mb-2">
          <div>
            <h3 className="text-lg font-semibold border-b pb-1">Your Company Information</h3>
            <p className="text-xs text-gray-500 mt-1">From Settings. Logo and capability statement are set there too.</p>
          </div>
          <button
            onClick={() => setEditingCompanyInfo(!editingCompanyInfo)}
            className="text-xs bg-gray-200 hover:bg-gray-300 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 px-2 py-1 rounded"
          >
            {editingCompanyInfo ? 'Done Editing' : 'Edit Company Info'}
          </button>
        </div>

        <div className="flex gap-4 items-start">
          <CompanyLogo src={getLogoSrc(settings)} className="w-20 h-20 shrink-0 rounded-md bg-gray-50 dark:bg-slate-800 p-1" />
          {editingCompanyInfo ? (
            <div className="grid grid-cols-2 gap-4 w-full">
              <div>
                <label className="block text-sm font-medium text-gray-700">Company Name</label>
                <input
                  type="text"
                  name="name"
                  value={companyInfo.name}
                  onChange={handleCompanyChange}
                  className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 text-gray-900 dark:text-white focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Phone</label>
                <input
                  type="text"
                  name="phone"
                  value={companyInfo.phone}
                  onChange={handleCompanyChange}
                  className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Address</label>
                <input
                  type="text"
                  name="address"
                  value={companyInfo.address}
                  onChange={handleCompanyChange}
                  className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Email</label>
                <input
                  type="text"
                  name="email"
                  value={companyInfo.email}
                  onChange={handleCompanyChange}
                  className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">City</label>
                <input
                  type="text"
                  name="city"
                  value={companyInfo.city}
                  onChange={handleCompanyChange}
                  className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">Website</label>
                <input
                  type="text"
                  name="website"
                  value={companyInfo.website}
                  onChange={handleCompanyChange}
                  className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 p-4 bg-gray-50 dark:bg-slate-800 rounded-lg w-full">
              <div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Company Name:</p>
                <p className="font-semibold text-gray-900 dark:text-gray-100">
                  {companyInfo.name.trim() || COMPANY_SETUP_INCOMPLETE_MESSAGE}
                </p>
              </div>
              <div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Phone:</p>
                <p className="text-gray-900 dark:text-gray-100">{companyInfo.phone}</p>
              </div>
              <div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Address:</p>
                <p className="text-gray-900 dark:text-gray-100">{companyInfo.address}</p>
              </div>
              <div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Email:</p>
                <p className="text-gray-900 dark:text-gray-100">{companyInfo.email}</p>
              </div>
              <div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">City:</p>
                <p className="text-gray-900 dark:text-gray-100">{companyInfo.city}</p>
              </div>
              <div>
                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Website:</p>
                <p className="text-gray-900 dark:text-gray-100">{companyInfo.website}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Client Information - Hidden when printing */}
      <div className="mb-6 print:hidden">
        <h3 className="text-lg font-semibold mb-2 border-b pb-1">Client Information (For Quote)</h3>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700">Client Name</label>
            <input
              type="text"
              name="name"
              value={clientInfo.name}
              onChange={handleClientChange}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Enter client name"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Phone</label>
            <input
              type="text"
              name="phone"
              value={clientInfo.phone}
              onChange={handleClientChange}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Enter client phone"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Company</label>
            <input
              type="text"
              name="company"
              value={clientInfo.company}
              onChange={handleClientChange}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Enter client company"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Email</label>
            <input
              type="text"
              name="email"
              value={clientInfo.email}
              onChange={handleClientChange}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Enter client email"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-sm font-medium text-gray-700">Address</label>
            <input
              type="text"
              name="address"
              value={clientInfo.address}
              onChange={handleClientChange}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Enter client address"
            />
          </div>
        </div>
      </div>

      {/* Quote Information */}
      <div className="mb-6 print:hidden">
        <h3 className="text-lg font-semibold mb-2 border-b pb-1">Project and Quote Details</h3>
        
        {/* Price Adjustment Controls */}
        <div className="bg-blue-50 p-4 rounded-lg mb-4 border border-blue-200">
          <label className="block text-sm font-medium text-gray-700 mb-2">
            💰 Price Adjustment Controls
          </label>
          
          {/* Built-in Professional Markup Display */}
          <div className="mb-3 p-3 bg-green-50 border border-green-200 rounded">
            <div className="flex items-center justify-between">
              <span className="text-sm text-green-800 font-medium">✅ Professional Markup (Built-in)</span>
              <span className="text-sm text-green-700 font-semibold">
                {estimateData && estimateData.markup > 0 ? '20%' : 'Not included'}
              </span>
            </div>
            <p className="text-xs text-green-700 mt-1">
              {estimateData && estimateData.markup > 0
                ? 'This estimate includes the 20% professional markup for overhead, insurance, and profit.'
                : 'This estimate was calculated without the 20% professional markup.'}
            </p>
          </div>
          
          {/* Additional Adjustment Controls */}
          <div className="flex items-center">
            <label htmlFor="markupAdjustment" className="text-sm font-medium text-gray-700 mr-3">Additional Adjustment:</label>
            <input
              id="markupAdjustment"
              type="number"
              min={QUOTE_ADJUSTMENT_MIN_PERCENT}
              max={QUOTE_ADJUSTMENT_MAX_PERCENT}
              step="1"
              value={markupPercentage}
              onChange={handleMarkupChange}
              className="block w-24 px-3 py-2 bg-white border border-gray-300 rounded-md text-sm shadow-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
            <span className="ml-2 text-gray-700">%</span>
            <div className="ml-4 text-sm text-gray-600">
              {markupPercentage > 0 ? (
                <span className="text-blue-700">+{markupPercentage}% increase</span>
              ) : markupPercentage < 0 ? (
                <span className="text-orange-700">{markupPercentage}% discount</span>
              ) : (
                <span className="text-gray-600">No additional adjustment</span>
              )}
            </div>
          </div>
          <p className="text-xs text-gray-600 mt-2">
            Applies to the whole quote subtotal. Use positive values to increase the price or negative values to discount it.
            A value other than 0% changes the customer documents and leaves the estimate screen unchanged.
          </p>
          {estimateData && (
            <p className="text-sm text-gray-700 mt-2" data-testid="adjusted-quote-total">
              Quote subtotal: <span className="font-semibold">{formatCurrency(shownAmounts.subtotal)}</span>
              {' · '}Total with tax:{' '}
              <span className="font-semibold">{formatCurrency(shownAmounts.finalTotal)}</span>
            </p>
          )}
          {estimateData && isQuoteBelowCost(estimateData, markupPercentage) && (
            <p className="text-sm font-medium text-red-700 mt-1" role="alert" data-testid="below-cost-warning">
              This discount prices the job below cost ({formatCurrency(estimateData.totalBeforeMarkup)} before markup).
            </p>
          )}
        </div>
        
        {proposal && (
          <section
            aria-labelledby="proposal-preview-heading"
            className="mb-4 rounded-lg border border-gray-200 p-4 dark:border-gray-700"
            data-testid="proposal-preview"
          >
            <h4 id="proposal-preview-heading" className="mb-3 text-base font-semibold text-gray-800 dark:text-gray-200">
              {proposal.documentTitle} preview
            </h4>
            <ProposalSummary proposal={proposal} showSections />
          </section>
        )}

        {/* Quote Counter Input */}
        <div className="bg-gray-50 p-4 rounded-lg mb-4 border border-gray-200">
          <label htmlFor="quoteCounter" className="block text-sm font-medium text-gray-700 mb-2">
            Quote Number
          </label>
          <div className="flex items-center">
            <input
              id="quoteCounter"
              type="number"
              min="1"
              step="1"
              value={quoteCounter}
              onChange={(e) => {
                const newValue = parseInt(e.target.value, 10);
                if (!isNaN(newValue) && newValue > 0) {
                  setQuoteCounter(newValue);
                  // Save to localStorage
                  if (typeof window !== 'undefined') {
                    localStorage.setItem('quoteCounter', newValue.toString());
                  }
                  // Update the quote number in quoteInfo
                  setQuoteInfo(prev => ({
                    ...prev,
                    quoteNumber: `Q-${new Date().getFullYear()}-${newValue}`
                  }));
                }
              }}
              className="block w-24 px-3 py-2 bg-white border border-gray-300 rounded-md text-sm shadow-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
            />
            <div className="ml-4 text-sm text-gray-600">
              Current Quote #: <span className="font-semibold">{quoteCounter}</span>
        </div>
      </div>
          <p className="text-xs text-gray-500 mt-2">
            Quote counter starts from 121 and will be remembered between sessions.
          </p>
    </div>
        
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700">Project Name</label>
            <input
              type="text"
              name="projectName"
              value={quoteInfo.projectName}
              onChange={handleQuoteChange}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Enter project name"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Quote Number</label>
            <input
              type="text"
              name="quoteNumber"
              value={quoteInfo.quoteNumber}
              onChange={handleQuoteChange}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Quote number (auto-generated)"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Project Address</label>
            <input
              type="text"
              name="projectAddress"
              value={quoteInfo.projectAddress}
              onChange={handleQuoteChange}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Enter project location"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Valid Until</label>
            <input
              type="text"
              name="validUntil"
              value={quoteInfo.validUntil}
              onChange={handleQuoteChange}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Expiration date (auto-generated)"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-sm font-medium text-gray-700">Notes</label>
            <textarea
              name="notes"
              value={quoteInfo.notes}
              onChange={handleQuoteChange}
              rows={3}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Additional notes about the project"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-sm font-medium text-gray-700">Terms & Conditions</label>
            <textarea
              name="terms"
              value={quoteInfo.terms}
              onChange={handleQuoteChange}
              rows={8}
              className="mt-1 block w-full px-3 py-2 bg-white dark:bg-slate-800 border border-gray-300 dark:border-gray-600 rounded-md text-sm shadow-sm placeholder-gray-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="Terms and conditions for the quote"
            />
          </div>
        </div>
      </div>


    </div>
  );
};

export default QuoteTemplate;
