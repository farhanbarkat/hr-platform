import mongoose from "mongoose";

const connectDB = async () => {
  try {
    const connectionInstance = await mongoose.connect(
      `${process.env.MONGODB_URI}`
    );
    const expectedDatabaseName = process.env.SUPERADMIN_DATABASE_NAME;
    if (expectedDatabaseName && connectionInstance.connection.name !== expectedDatabaseName) {
      throw new Error('Connected database does not match SUPERADMIN_DATABASE_NAME.');
    }

    console.log(
      " MongoDB connected !! DB HOST:",
      connectionInstance.connection.host,
      "DB NAME:",
      connectionInstance.connection.name
    );
  } catch (error) {
    console.log(" MONGODB connection Failed:", error);
    process.exit(1);
  }
};

export default connectDB;
