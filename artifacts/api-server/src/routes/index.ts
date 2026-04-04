import { Router, type IRouter } from "express";
import healthRouter from "./health";
import autoreelRouter from "./autoreel";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/autoreel", autoreelRouter);

export default router;
