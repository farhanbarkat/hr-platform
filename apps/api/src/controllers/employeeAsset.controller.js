import { EmployeeAsset } from '../models/employeeAsset.model.js';
import { Employee } from '../models/employee.model.js';
import { ApiError } from '../utils/ApiError.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isHrOrAdmin, resolveActorEmployee } from '../services/teamScope.service.js';

export const assignAsset = asyncHandler(async (req, res) => {
  if (!isHrOrAdmin(req.user)) throw new ApiError(403, 'Only HR or Company Admin can assign assets.');
  const companyId = req.companyId || req.user.companyId;
  const { employeeId, name, assetType, serialNumber, notes } = req.body;
  if (!employeeId || !String(name || '').trim()) throw new ApiError(400, 'Employee and asset name are required.');
  const employee = await Employee.findOne({ _id: employeeId, companyId });
  if (!employee) throw new ApiError(404, 'Employee not found.');

  const asset = await EmployeeAsset.create({
    companyId,
    employeeId,
    name: String(name).trim(),
    assetType: assetType || 'OTHER',
    serialNumber: String(serialNumber || '').trim(),
    notes: String(notes || '').trim(),
    assignedBy: req.user._id,
  });
  return res.status(201).json(new ApiResponse(201, asset, 'Asset assigned.'));
});

export const listAssets = asyncHandler(async (req, res) => {
  const companyId = req.companyId || req.user.companyId;
  const query = { companyId };
  if (req.query.employeeId) query.employeeId = req.query.employeeId;
  if (req.query.status) query.status = String(req.query.status).toUpperCase();
  if (!isHrOrAdmin(req.user)) {
    const employee = await resolveActorEmployee(req);
    query.employeeId = employee?._id;
  }
  const assets = await EmployeeAsset.find(query)
    .populate('employeeId', 'firstName lastName employeeId')
    .sort({ createdAt: -1 })
    .lean();
  return res.status(200).json(new ApiResponse(200, assets, 'Assets retrieved.'));
});

export const returnAsset = asyncHandler(async (req, res) => {
  if (!isHrOrAdmin(req.user)) throw new ApiError(403, 'Only HR or Company Admin can record an asset return.');
  const companyId = req.companyId || req.user.companyId;
  const asset = await EmployeeAsset.findOne({ _id: req.params.id, companyId });
  if (!asset) throw new ApiError(404, 'Asset not found.');
  if (asset.status === 'RETURNED') throw new ApiError(400, 'This asset is already returned.');
  asset.status = 'RETURNED';
  asset.returnedAt = new Date();
  asset.returnedBy = req.user._id;
  await asset.save();
  return res.status(200).json(new ApiResponse(200, asset, 'Asset marked returned.'));
});
