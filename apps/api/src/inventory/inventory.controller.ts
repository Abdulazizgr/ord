import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, Request } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { InventoryService } from './inventory.service';
import { LocationType } from '@cafe/shared-types';

@UseGuards(AuthGuard('jwt'))
@Controller('inventory')
export class InventoryController {
  constructor(private inventoryService: InventoryService) {}

  @Get('balances')
  async getBalances(@Query('location') location?: LocationType, @Query('role') role?: string) {
    if (role === 'HEAD_CHEF' || role === 'KITCHEN_STOREKEEPER' || role === 'KITCHEN_STAFF') {
      return this.inventoryService.getStockBalances(LocationType.KITCHEN_STORE);
    }
    return this.inventoryService.getStockBalances(location);
  }

  @Post('sync-catalog')
  async syncCatalog() {
    await this.inventoryService.syncFiveGChickenCatalogSafely();
    return { success: true };
  }

  @Get('categories')
  async getStockCategories() {
    return this.inventoryService.getStockCategories();
  }

  @Post('categories')
  async createStockCategory(@Body() body: { name: string; userId?: string }) {
    return this.inventoryService.createStockCategory(body.name, body.userId);
  }

  @Patch('categories')
  async renameStockCategory(@Body() body: { oldName: string; newName: string; userId?: string }) {
    return this.inventoryService.renameStockCategory(body.oldName, body.newName, body.userId);
  }

  @Delete('categories')
  async deleteStockCategory(@Body() body: { name: string; userId?: string }, @Query('name') queryName?: string) {
    return this.inventoryService.deleteStockCategory(body?.name || queryName || '', body?.userId);
  }

  @Post('ingredients/:id/flag-low-stock')
  async flagLowStock(@Param('id') id: string, @Body() body: { userId?: string }) {
    return this.inventoryService.flagIngredientLowStock(id, body?.userId);
  }

  @Post('ingredients/:id/give-kitchen')
  async giveNonCountableToKitchen(
    @Param('id') id: string,
    @Body() body: { quantity: number; userId?: string; notes?: string },
  ) {
    return this.inventoryService.giveNonCountableToKitchen(id, body.quantity, body?.userId, body?.notes);
  }

  @Patch('ingredients/:id/meta')
  async updateIngredientMeta(
    @Param('id') id: string,
    @Body() body: { isCountable?: boolean; manualLowStockFlag?: boolean; userId?: string },
  ) {
    return this.inventoryService.setIngredientMeta(id, body, body?.userId);
  }

  @Get('ingredients/meta')
  async getIngredientsMeta() {
    const map = await this.inventoryService.getIngredientMetaMap();
    return Object.fromEntries(map.entries());
  }

  @Get('stock-add-requests')
  async getStockAddRequests() {
    return this.inventoryService.getStockAddRequests();
  }

  @Post('stock-add-requests')
  async createStockAddRequest(
    @Body() body: { userId: string; items: { ingredientId: string; quantity: number; notes?: string }[]; notes?: string },
  ) {
    return this.inventoryService.createStockAddRequest(body.userId, body.items, body.notes);
  }

  @Post('stock-add-requests/:id/approve')
  async approveStockAddRequest(@Param('id') id: string, @Body() body: { userId: string }) {
    return this.inventoryService.reviewStockAddRequest(id, body.userId, true);
  }

  @Post('stock-add-requests/:id/reject')
  async rejectStockAddRequest(@Param('id') id: string, @Body() body: { userId: string }) {
    return this.inventoryService.reviewStockAddRequest(id, body.userId, false);
  }

  @Get('alerts')
  async getAlerts(@Query('role') role?: string) {
    const loc = (role === 'HEAD_CHEF' || role === 'KITCHEN_STOREKEEPER' || role === 'KITCHEN_STAFF')
      ? LocationType.KITCHEN_STORE
      : undefined;
    return this.inventoryService.getLowStockAlerts(loc);
  }

  @Get('transfers')
  async getTransfers() {
    return this.inventoryService.getTransfers();
  }

  @Post('transfers/request')
  async requestTransfer(
    @Body()
    body: {
      requestedById: string;
      items: { ingredientId: string; requestedQty: number; unitId: string }[];
      notes?: string;
    },
  ) {
    return this.inventoryService.requestTransfer(body.requestedById, body.items, body.notes);
  }

  @Post('transfers/:id/dispatch')
  async dispatchTransfer(
    @Param('id') id: string,
    @Body()
    body: {
      approvedById: string;
      dispatchedItems: { itemId: string; dispatchedQty: number }[];
    },
  ) {
    return this.inventoryService.dispatchTransfer(id, body.approvedById, body.dispatchedItems);
  }

  @Post('transfers/dispatch-batch')
  async dispatchDirectBatch(
    @Body()
    body: {
      senderId?: string;
      userId?: string;
      items: { ingredientId: string; quantity: number }[];
      notes?: string;
    },
  ) {
    const sender = body.senderId || body.userId || '';
    return this.inventoryService.dispatchDirectBatch(sender, body.items, body.notes);
  }

  @Post('transfers/:id/reject')
  async rejectTransfer(
    @Param('id') id: string,
    @Body()
    body: {
      rejectedById?: string;
      userId?: string;
      reason?: string;
    },
  ) {
    const rejector = body.rejectedById || body.userId || '';
    return this.inventoryService.rejectTransfer(id, rejector, body.reason);
  }

  @Patch('ingredients/:id/thresholds')
  async updateIngredientThresholds(
    @Param('id') id: string,
    @Body()
    body: {
      reorderThresholdMain?: number;
      reorderThresholdKitchen?: number;
    },
  ) {
    return this.inventoryService.updateIngredientThresholds(id, body);
  }

  @Post('transfers/:id/receive')
  async receiveTransfer(
    @Param('id') id: string,
    @Body()
    body: {
      receivedById?: string;
      userId?: string;
      receivedItems?: { itemId?: string; ingredientId?: string; receivedQty: number }[];
      items?: { itemId?: string; ingredientId?: string; receivedQty: number }[];
    },
  ) {
    const receiverId = body.receivedById || body.userId || '';
    const items = body.receivedItems || body.items || [];
    return this.inventoryService.receiveTransfer(id, receiverId, items);
  }

  @Post('wastage')
  async recordWastage(
    @Body()
    body: {
      userId: string;
      ingredientId: string;
      quantity: number;
      reason: string;
      locationType?: LocationType;
    },
  ) {
    return this.inventoryService.recordWastage(
      body.userId,
      body.ingredientId,
      body.quantity,
      body.reason,
      body.locationType,
    );
  }

  @Post('wastage/dish')
  async recordDishWastage(
    @Body()
    body: {
      userId: string;
      menuItemId: string;
      quantity: number;
      reason: string;
    },
  ) {
    return this.inventoryService.recordDishWastage(
      body.userId,
      body.menuItemId,
      body.quantity,
      body.reason,
    );
  }

  @Get('wastage/requests')
  async getWastageRequests() {
    return this.inventoryService.getWastageRequests();
  }

  @Post('wastage/:id/confirm')
  async confirmWastageRequest(@Param('id') id: string, @Body() body: { userId: string }) {
    return this.inventoryService.confirmWastageRequest(id, body.userId);
  }

  @Post('wastage/:id/reject')
  async rejectWastageRequest(@Param('id') id: string, @Body() body: { userId: string }) {
    return this.inventoryService.rejectWastageRequest(id, body.userId);
  }

  @Get('ledger')
  async getLedger(
    @Query('limit') limit?: string,
    @Query('page') page?: string,
    @Query('type') type?: string,
    @Query('search') search?: string,
    @Query('date') date?: string,
  ) {
    const lim = limit !== undefined ? parseInt(limit, 10) : undefined;
    const pg = page ? parseInt(page, 10) : 1;
    return this.inventoryService.getLedger(lim, pg, type, search, date);
  }

  @Get('suppliers')
  async getSuppliers() {
    return this.inventoryService.getSuppliers();
  }

  @Post('suppliers')
  async createSupplier(@Body() body: { name: string; contactPerson?: string; phone?: string; email?: string; address?: string }) {
    return this.inventoryService.createSupplier(body);
  }

  @Patch('suppliers/:id')
  async updateSupplier(
    @Param('id') id: string,
    @Body() body: { name?: string; contactPerson?: string; phone?: string; email?: string; address?: string },
  ) {
    return this.inventoryService.updateSupplier(id, body);
  }

  @Delete('suppliers/:id')
  async deleteSupplier(@Param('id') id: string) {
    return this.inventoryService.deleteSupplier(id);
  }

  @Post('purchases')
  async recordPurchaseReceipt(
    @Body()
    body: {
      supplierId: string;
      invoiceNumber?: string;
      createdById: string;
      notes?: string;
      destinationLocationType?: 'MAIN_STORE' | 'KITCHEN_STORE';
      items: { ingredientId: string; quantity: number; totalCost: number; unitId: string }[];
    },
  ) {
    return this.inventoryService.recordPurchaseReceipt(body);
  }

  @Post('recipes')
  async updateRecipe(
    @Body()
    body: {
      menuItemId: string;
      yieldPortions: number;
      ingredientsList: { ingredientId: string; quantity: number; unitId: string }[];
    },
  ) {
    return this.inventoryService.updateRecipe(body.menuItemId, body.yieldPortions, body.ingredientsList);
  }

  @Post('adjust')
  async adjustStock(
    @Request() req: any,
    @Body()
    body: {
      userId?: string;
      locationType: LocationType;
      ingredientId: string;
      deltaQuantity?: number;
      targetQuantity?: number;
      reason: string;
    },
  ) {
    const actorId = req.user?.id || body.userId || '';
    return this.inventoryService.adjustStock(
      actorId,
      body.locationType,
      body.ingredientId,
      body.deltaQuantity,
      body.reason,
      {
        targetQuantity: body.targetQuantity,
        actorRole: req.user?.role,
      },
    );
  }

  @Post('transfers/direct-dispatch')
  async directDispatch(
    @Body()
    body: {
      sentById?: string;
      userId?: string;
      items?: { ingredientId: string; quantity: number }[];
      ingredientId?: string;
      quantity?: number;
      notes?: string;
    },
  ) {
    const senderId = body.sentById || body.userId || '';
    const items = body.items || (body.ingredientId && body.quantity ? [{ ingredientId: body.ingredientId, quantity: Number(body.quantity) }] : []);
    return this.inventoryService.directDispatchTransfer(senderId, items, body.notes);
  }

  @Get('ingredients')
  async getIngredients() {
    return this.inventoryService.getIngredients();
  }

  @Get('units')
  async getUnits() {
    return this.inventoryService.getUnits();
  }

  @Post('ingredients')
  async createIngredient(
    @Body()
    body: {
      name: string;
      sku?: string;
      category?: string;
      baseUnitId: string;
      currentCostPerBaseUnit: number;
      reorderThresholdMain?: number;
      reorderThresholdKitchen?: number;
      initialMainStock?: number;
      initialKitchenStock?: number;
    },
  ) {
    return this.inventoryService.createIngredient(body);
  }

  @Patch('ingredients/:id')
  async updateIngredient(
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      sku?: string;
      category?: string;
      baseUnitId?: string;
      currentCostPerBaseUnit?: number;
      reorderThresholdMain?: number;
      reorderThresholdKitchen?: number;
      isActive?: boolean;
    },
  ) {
    return this.inventoryService.updateIngredient(id, body);
  }

  @Delete('ingredients/:id')
  async deleteIngredient(@Param('id') id: string) {
    return this.inventoryService.deleteIngredient(id);
  }
}
