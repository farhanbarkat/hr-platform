import { useEffect, useRef, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';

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
      setError(err.response?.data?.message || 'Failed to load employee documents.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timeout = setTimeout(() => loadDocuments(), 0);
    return () => clearTimeout(timeout);
  }, [employee._id]);

  const uploadToS3 = (uploadUrl, selectedFile, contentType) => new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PUT', uploadUrl);
    // Must match Content-Type signed into the presigned URL (R2 rejects host-only + unsigned Content-Type).
    request.setRequestHeader('Content-Type', contentType || selectedFile.type || 'application/octet-stream');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) setUploadProgress(Math.round((event.loaded / event.total) * 100));
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
        return;
      }
      reject(new Error(
        `Storage upload failed (HTTP ${request.status}). Check R2 CORS for ${window.location.origin} (PUT + Content-Type) and Coolify AWS_ENDPOINT / R2 keys.`
      ));
    };
    request.onerror = () => reject(new Error(
      `Storage upload blocked (network/CORS). In R2 bucket CORS allow origin ${window.location.origin}, methods PUT/GET/HEAD, and header Content-Type.`
    ));
    request.send(selectedFile);
  });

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
      setUploadStage('Preparing secure upload...');
      const mimeType = file.type || 'application/octet-stream';
      const uploadResponse = await apiClient.post('/documents/upload-url', {
        employeeId: employee._id,
        fileName: file.name,
        fileType: mimeType,
        documentType,
      });
      const upload = uploadResponse.data?.data;
      if (!upload?.uploadUrl || !upload?.s3Key) throw new Error('Upload URL was not returned.');

      setUploadStage('Uploading directly to secure storage...');
      await uploadToS3(upload.uploadUrl, file, mimeType);

      setUploadStage('Security scan in progress...');
      const confirmationResponse = await apiClient.post('/documents', {
        employeeId: employee._id,
        documentType,
        fileName: file.name,
        mimeType,
        s3Key: upload.s3Key,
        expiryDate: expiryDate || null,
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
        : message || 'Failed to upload document.');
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
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-[#EBEBEB] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#EBEBEB] bg-[#FAFAFA] px-5 py-4">
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#4D4D4D]">Employee Documents</span>
            <h2 className="text-base font-bold text-[#171717]">{employee.firstName} {employee.lastName}</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-xl text-[#4D4D4D] hover:text-[#171717]">&times;</button>
        </div>

        <div className="space-y-5 p-5">
          {error && <div role="alert" className="rounded border border-[#F7D4D6] bg-[#F7D4D6] p-3 text-xs text-[#EE0000]">{error}</div>}

          <form onSubmit={handleUpload} className="space-y-4 rounded-lg border border-[#EBEBEB] bg-[#FAFAFA] p-4">
            <div>
              <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Document Type</label>
              <select value={documentType} onChange={(event) => setDocumentType(event.target.value)} className="w-full rounded border border-[#EBEBEB] bg-white px-2 py-2 text-xs">
                {DOCUMENT_TYPES.map((type) => <option key={type} value={type}>{type.replace('_', ' ')}</option>)}
              </select>
            </div>
            <div
              onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded border-2 border-dashed p-5 text-center transition-colors ${isDragging ? 'border-[#0070F3] bg-[#D3E5FF]' : 'border-[#EBEBEB] bg-white'}`}
            >
              <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">File</label>
              <input ref={fileInputRef} required={!file} type="file" onChange={(event) => selectFile(event.target.files?.[0])} className="w-full rounded border border-[#EBEBEB] bg-white px-2 py-1.5 text-xs" />
              <p className="mt-2 text-[11px] text-[#4D4D4D]">Drag and drop a file here, or choose one above.</p>
              {file && <p className="mt-2 truncate text-xs font-medium text-[#171717]">Selected: {file.name}</p>}
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto] md:items-end">
              <div>
              <label className="mb-1 block text-[10px] font-mono font-bold uppercase text-[#4D4D4D]">Expiry Date</label>
              <input type="date" value={expiryDate} onChange={(event) => setExpiryDate(event.target.value)} className="w-full rounded border border-[#EBEBEB] bg-white px-2 py-2 text-xs" />
              </div>
              <button type="submit" disabled={uploading} className="rounded bg-[#0070F3] px-4 py-2 text-xs font-mono font-bold text-white disabled:opacity-50">
                {uploading ? 'PROCESSING...' : 'UPLOAD'}
              </button>
            </div>
            {(uploading || uploadStage) && <div className="space-y-1">
              <div className="flex justify-between text-[10px] font-mono text-[#4D4D4D]"><span>{uploadStage}</span><span>{uploadProgress}%</span></div>
              <div className="h-2 overflow-hidden rounded bg-[#EBEBEB]"><div className="h-full bg-[#0070F3] transition-all" style={{ width: `${uploadProgress}%` }} /></div>
            </div>}
          </form>

          <div className="overflow-x-auto rounded-lg border border-[#EBEBEB]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFAFA] text-[10px] font-mono uppercase text-[#4D4D4D]"><tr><th className="px-3 py-2">File</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Expiry</th><th className="px-3 py-2 text-right">Action</th></tr></thead>
              <tbody className="divide-y divide-[#F5F5F5]">
                {loading ? <tr><td colSpan="5" className="p-6 text-center text-[#4D4D4D]">Loading documents...</td></tr> : documents.length === 0 ? <tr><td colSpan="5" className="p-6 text-center text-[#4D4D4D]">No documents uploaded.</td></tr> : documents.map((document) => (
                  <tr key={document._id}>
                    <td className="px-3 py-3 font-medium text-[#171717]">{document.fileName}</td>
                    <td className="px-3 py-3 text-[#4D4D4D]">{document.documentType}</td>
                    <td className="px-3 py-3"><span className={document.status === 'AVAILABLE' ? 'text-[#0070F3]' : document.status === 'QUARANTINED' ? 'text-[#EE0000]' : 'text-[#0070F3]'}>{document.status === 'QUARANTINED' ? 'REJECTED: SECURITY SCAN' : document.status}</span></td>
                    <td className="px-3 py-3 text-[#4D4D4D]">{document.expiryDate ? new Date(document.expiryDate).toLocaleDateString() : 'None'}</td>
                    <td className="px-3 py-3 text-right"><button type="button" disabled={document.status !== 'AVAILABLE'} onClick={() => handleDownload(document)} className="text-[10px] font-mono font-bold text-[#0070F3] disabled:text-[#888888]">DOWNLOAD</button></td>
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