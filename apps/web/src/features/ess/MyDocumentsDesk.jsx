import { useEffect, useState } from 'react';
import { apiClient } from '../../lib/apiClient.js';
import { useAuth } from '../../context/AuthContext.jsx';

export default function MyDocumentsDesk() {
  const { user } = useAuth();
  const [documents, setDocuments] = useState([]);
  const [error, setError] = useState('');
  const employeeId = user?.employeeId || user?.employee?._id;

  useEffect(() => {
    if (!employeeId) return;
    apiClient.get(`/documents/employee/${employeeId}`)
      .then((res) => setDocuments(res.data?.data || []))
      .catch((err) => setError(err.response?.data?.message || 'Could not load your documents.'));
  }, [employeeId]);

  const download = async (id) => {
    const res = await apiClient.get(`/documents/${id}/download-url`);
    const url = res.data?.data?.downloadUrl || res.data?.data?.url;
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-serif text-2xl font-bold text-[#171717]">My documents</h1>
        <p className="mt-1 text-xs text-[#4D4D4D]">Contracts, identity files, and letters stored on your employee record.</p>
      </div>
      {error ? <p className="text-xs text-[#EE0000]">{error}</p> : null}
      <div className="rounded-lg border border-[#EBEBEB] bg-white">
        {documents.length === 0 ? (
          <p className="p-4 text-xs text-[#4D4D4D]">No documents are stored on your profile yet.</p>
        ) : documents.map((doc) => (
          <div key={doc._id} className="flex items-center justify-between border-b border-[#F5F5F5] px-4 py-3 text-xs">
            <div>
              <p className="font-bold text-[#171717]">{doc.fileName || doc.documentType}</p>
              <p className="text-[#4D4D4D]">{doc.documentType} · {doc.status}</p>
            </div>
            <button type="button" onClick={() => download(doc._id)} className="rounded bg-[#0070F3] px-3 py-1.5 font-bold text-white">
              Download
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
