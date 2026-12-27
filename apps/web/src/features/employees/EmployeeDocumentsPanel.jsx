import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import SearchableSelect from '../../components/SearchableSelect.jsx';

const DOCUMENT_TYPES = ['CNIC', 'CONTRACT', 'CERTIFICATE', 'RESUME', 'OTHER'];

export default function EmployeeDocumentsPanel({ employee, onClose }) {
  const [documents, setDocuments] = useState([]);
  const [documentType, setDocumentType] = useState(DOCUMENT_TYPES[0]);
  const [expiryDate, setExpiryDate] = useState('');
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState('');
  const fileInputRef = useRef(null);

  const loadDocuments = async () => {
    try {
      setLoading(true);
      const response = await apiClient.get(`/documents/employee/${employee._id}`);
      const payload = response.data?.data || [];
      setDocuments(Array.isArray(payload) ? payload : []);
    } catch (err) {
      setError(err.response?.data?.message || 'Employee documents could not be loaded. Refresh the page and try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timeout = setTimeout(() => loadDocuments(), 0);
    return () => clearTimeout(timeout);
  }, [employee._id]);

  const selectFile = (selectedFile) => {
    if (!selectedFile) return;
    setFile(selectedFile);
    setError('');
  };

  const handleDrop = (event) => {
    event.preventDefault();
    setIsDragging(false);
    selectFile(event.dataTransfer.files?.[0]);
  };

  const handleUpload = async (event) => {
    event.preventDefault();
    if (!file) {
      setError('Choose a document file before uploading.');
      return;
    }

    try {
      setUploading(true);
      setError('');
      setUploadProgress(0);
      setUploadStage('Uploading via secure API...');
      const form = new FormData();
      form.append('file', file);
      form.append('employeeId', employee._id);
      form.append('documentType', documentType);
      if (expiryDate) form.append('expiryDate', expiryDate);

      const confirmationResponse = await apiClient.post('/documents/upload', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (event) => {
          if (event.total) setUploadProgress(Math.round((event.loaded / event.total) * 100));
        },
      });
      const confirmedDocument = confirmationResponse.data?.data;
      if (confirmedDocument?.status === 'QUARANTINED') {
        throw new Error('Security scan rejected this file. It has been quarantined and cannot be downloaded.');
      }

      setFile(null);
      setExpiryDate('');
      setUploadStage('Upload complete.');
      setUploadProgress(100);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadDocuments();
    } catch (err) {
      const responseData = err.response?.data;
      const status = responseData?.data?.status || responseData?.status;
      const message = responseData?.message || err.message || '';
      setError(status === 'QUARANTINED' || /quarantined|malware|security scan/i.test(message)
        ? 'Security scan rejected this file. It was quarantined and is not downloadable.'
        : message || 'The document could not be uploaded. Check the file type and size.');
      setUploadStage('Upload rejected.');
      await loadDocuments();
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (document) => {
    try {
      setError('');
      const response = await apiClient.get(`/documents/${document._id}/download-url`);
      const url = response.data?.data?.downloadUrl;
      if (!url) throw new Error('Download URL was not returned.');
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err.response?.data?.message || 'The download link expired or is unavailable. Request a fresh link and try again.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-[#E4E7EC] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#E4E7EC] bg-[#F8FAFC] px-5 py-4">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#475467]">Employee Documents</span>
            <h2 className="text-base font-bold text-[#101828]">{employee.firstName} {employee.lastName}</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-xl text-[#475467] hover:text-[#101828]">&times;</button>
        </div>

        <div className="space-y-5 p-5">
          {error && <div role="alert" className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 text-xs text-[#EE0000]">{error}</div>}

          <form onSubmit={handleUpload} className="space-y-4 rounded-lg border border-[#E4E7EC] bg-[#F8FAFC] p-4">
            <div>
              <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Document Type</label>
              <SearchableSelect value={documentType} onChange={(event) => setDocumentType(event.target.value)} className="w-full rounded border border-[#E4E7EC] bg-white px-2 py-2 text-xs">
                {DOCUMENT_TYPES.map((type) => <option key={type} value={type}>{type.replace('_', ' ')}</option>)}
              </SearchableSelect>
            </div>
            <div
              onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded border-2 border-dashed p-5 text-center transition-colors ${isDragging ? 'border-[#1570EF] bg-[#EFF4FF]' : 'border-[#E4E7EC] bg-white'}`}
            >
              <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">File</label>
              <input ref={fileInputRef} required={!file} type="file" onChange={(event) => selectFile(event.target.files?.[0])} className="w-full rounded border border-[#E4E7EC] bg-white px-2 py-1.5 text-xs" />
              <p className="mt-2 text-[11px] text-[#475467]">Drag and drop a file here, or choose one above.</p>
              {file && <p className="mt-2 truncate text-xs font-medium text-[#101828]">Selected: {file.name}</p>}
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto] md:items-end">
              <div>
              <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#475467]">Expiry Date</label>
              <input type="date" value={expiryDate} onChange={(event) => setExpiryDate(event.target.value)} className="w-full rounded border border-[#E4E7EC] bg-white px-2 py-2 text-xs" />
              </div>
              <button type="submit" disabled={uploading} className="rounded bg-[#1570EF] px-4 py-2 text-xs font-mono font-bold text-white disabled:opacity-50">
                {uploading ? 'PROCESSING...' : 'UPLOAD'}
              </button>
            </div>
            {(uploading || uploadStage) && <div className="space-y-1">
              <div className="flex justify-between text-[10px] font-mono text-[#475467]"><span>{uploadStage}</span><span>{uploadProgress}%</span></div>
              <div className="h-2 overflow-hidden rounded bg-[#E4E7EC]"><div className="h-full bg-[#1570EF] transition-all" style={{ width: `${uploadProgress}%` }} /></div>
            </div>}
          </form>

          <div className="overflow-x-auto rounded-lg border border-[#E4E7EC]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] text-[10px] font-mono uppercase text-[#475467]"><tr><th className="px-3 py-2">File</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Expiry</th><th className="px-3 py-2 text-right">Action</th></tr></thead>
              <tbody className="divide-y divide-[#F2F4F7]">
                {loading ? <tr><td colSpan="5" className="p-6 text-center text-[#475467]">Loading documents...</td></tr> : documents.length === 0 ? <tr><td colSpan="5" className="p-6 text-center text-[#475467]">No documents uploaded.</td></tr> : documents.map((document) => (
                  <tr key={document._id}>
                    <td className="px-3 py-3 font-medium text-[#101828]">{document.fileName}</td>
                    <td className="px-3 py-3 text-[#475467]">{document.documentType}</td>
                    <td className="px-3 py-3"><span className={document.status === 'AVAILABLE' ? 'text-[#1570EF]' : document.status === 'QUARANTINED' ? 'text-[#EE0000]' : 'text-[#1570EF]'}>{document.status === 'QUARANTINED' ? 'REJECTED: SECURITY SCAN' : document.status}</span></td>
                    <td className="px-3 py-3 text-[#475467]">{document.expiryDate ? new Date(document.expiryDate).toLocaleDateString() : 'None'}</td>
                    <td className="px-3 py-3 text-right"><button type="button" disabled={document.status !== 'AVAILABLE'} onClick={() => handleDownload(document)} className="text-[10px] font-mono font-bold text-[#1570EF] disabled:text-[#667085]">DOWNLOAD</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}