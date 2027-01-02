Feature: Live Navigation
  As a player navigating between shops
  I want live tracking of my position
  So that I can follow the optimal route hands-free

  # Time runs on Playwright's clock: "N seconds pass" and standing at a shop
  # take no real time.

  Background:
    Given time runs on a controllable clock
    And the app is loaded with shops in overworld and nether
    And I have items from multiple shops in my cart

  # ============================================================================
  # Starting Navigation
  # ============================================================================

  @navigation @start
  Scenario: Starting navigation opens nav dialog and centers on player
    Given player "TestPlayer" is in the overworld at (0, 0)
    And I enter "TestPlayer" as my player name
    When I click "Start Navigation"
    Then the cart dialog should close
    And the navigation dialog should open
    And the map should be centered on the player position
    And player position polling should begin

  @navigation @start @error
  Scenario: Cannot start navigation without player name
    Given the player name input is empty
    When I click "Start Navigation"
    Then I should see an error about missing player name
    And navigation should not start

  # ============================================================================
  # The Route view (ADR-058): a tab while navigating
  # ============================================================================

  @navigation @views
  Scenario: Navigation shows in the Route view; leaving it keeps navigating, and End route ends it
    Given I am navigating as "TestPlayer" at (0, 0)
    Then the Route view shows the navigation map in the page, under the search
    When I choose the "Trades" tab
    Then the trades show in the table
    And the Route tab is there
    # Navigating on: arriving at a shop still buys it
    When player moves to (100, 197)
    And I stay at the shop for 5 seconds
    And I choose the "Route" tab
    Then the Route view shows the navigation map in the page, under the search
    When I end the route
    Then the Route tab is gone
    And the shop at (100, 200) is bought: off my cart

  @navigation @views
  Scenario: Away from the Route view the map neither moves nor loads tiles; back, it follows me again
    Given I am navigating as "TestPlayer" at (0, 0)
    When I leave the Route view while the player walks to (3000, 3000)
    Then the hidden map requested no tiles
    When I choose the "Route" tab
    Then the map should be centered on the player position
    And the map loads the tiles around (3000, 3000)

  # The cart's button follows navigation: it ends the one running, as End route does
  @navigation @views
  Scenario: While navigating, the cart's Route tab offers to stop navigating, not to start again
    Given I am navigating as "TestPlayer" at (0, 0)
    When I open the navigate tab
    Then the navigation button says "Stop Navigation"
    When I click "Stop Navigation"
    Then the Route tab is gone
    And the navigation button says "Start Navigation"

  # Escape only closes modals and menus; it never leaves a view (ADR-058, amended 2027-01)
  @navigation @views @keyboard
  Scenario: Escape does not leave the Route view; the tabs and Back do, by keyboard too
    Given I am navigating as "TestPlayer" at (0, 0)
    When I press "Escape"
    Then the "Route" view is still shown at "#route"
    When I press "ArrowRight" on the "Route" tab
    Then the "Trades" tab has the focus
    And the trades show in the table
    When I go back in the browser
    Then the Route view shows the navigation map in the page, under the search

  @navigation @views @touch
  Scenario: On a phone the Route view fills the screen under the search, its buttons made for touch
    Given the screen is a phone's, 390 pixels wide
    And I am navigating as "TestPlayer" at (0, 0)
    Then the Route view shows the navigation map in the page, under the search
    When I tap the Route view's End route
    Then the Route tab is gone

  @navigation @views @error
  Scenario: The Route view's address after navigation ended shows the trades
    Given I am navigating as "TestPlayer" at (0, 0)
    When I end the route
    And I close the cart
    And I go forward in the browser
    Then the trades show in the table
    And the Route tab is gone

  # ============================================================================
  # Follow Mode Toggle
  # ============================================================================

  @navigation @follow-toggle
  Scenario: Follow toggle button starts in follow mode
    Given player "TestPlayer" is in the overworld at (100, 200)
    When I start navigation
    Then the follow toggle button should show follow mode
    And the follow toggle button tooltip should say "Auto-follow enabled"

  @navigation @follow-toggle
  Scenario: Panning the map switches to manual mode
    Given I am navigating as "TestPlayer" at (100, 200)
    When I pan the map
    Then the follow toggle button should show manual mode
    And the follow toggle button tooltip should say "Auto-follow disabled (click to re-center)"

  # Any move the app does not make is mine (ADR-065), whatever the gesture
  @navigation @follow-toggle @keyboard
  Scenario: Zooming the map with a key or the wheel hands it to me, and it stays where I put it
    Given I am navigating as "TestPlayer" at (100, 200)
    When I zoom the navigation map out with the "-" key
    Then the follow toggle button should show manual mode
    And the map keeps the zoom I chose while the player moves
    When I click the follow toggle button
    And I zoom the navigation map out with the mouse wheel
    Then the follow toggle button should show manual mode
    And the map keeps the zoom I chose while the player moves

  @navigation @follow-toggle @view-toggle
  Scenario: Switching the world shown keeps me on the new map, without waiting for a new position
    Given I am navigating as "TestPlayer" at (100, 200)
    And I switch to manual view mode
    And the clock is paused
    When I click the world toggle button
    Then the player marker is on the map at once

  @navigation @follow-toggle
  Scenario: Clicking toggle in manual mode re-centers on player
    Given I am navigating as "TestPlayer" at (100, 200)
    And the mode is manual
    When I click the follow toggle button
    Then the map should be centered on the player position
    And the follow toggle button should show follow mode

  # ============================================================================
  # Player Position Tracking
  # ============================================================================

  @navigation @player-tracking
  Scenario: Player marker appears on map
    Given player "TestPlayer" is in the overworld at (100, 200)
    When I start navigation
    Then a player marker should appear on the map at (100, 200)

  @navigation @player-tracking
  Scenario: Player marker updates when position changes
    Given I am navigating as "TestPlayer" at (100, 200)
    When the player API returns position (150, 250)
    Then the player marker should move to (150, 250)

  @navigation @player-tracking
  Scenario: Player marker shows heading direction
    Given I am navigating as "TestPlayer" with yaw 90
    When the player marker renders
    Then it should show an arrow pointing west

  @navigation @player-tracking @error
  Scenario: Player not found shows error message
    Given I am navigating as "NonExistentPlayer"
    When the player API is polled
    Then I should see "not found" in the distance display

  # ============================================================================
  # Live Distance Display
  # ============================================================================

  @navigation @distance
  Scenario: Live distance updates as player moves
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    Then the distance display should show "224 blocks"
    When the player moves to (50, 100)
    Then the distance display should show "112 blocks"

  # The name field may change while navigating (typing, a synced device): navigation keeps its player
  @navigation @player-tracking @error
  Scenario: Typing another name while navigating keeps following the player navigation started for
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    When I type "SomeoneElse" as the player name in the cart
    And the player moves to (50, 100)
    Then the distance display should show "112 blocks"
    And I should not see "not found" in the distance display

  @navigation @distance @nether
  Scenario: Shows distance to nether shop using overworld-equivalent coordinates
    Given I am navigating as "TestPlayer" in the overworld
    And the next shop is in the nether
    Then the distance display should show "blocks"
    And the distance display should show a fire indicator for nether

  # ============================================================================
  # Auto-Advance
  # ============================================================================

  @navigation @auto-advance
  Scenario: A shop I arrive at is bought: it leaves the cart and the route goes on to the next
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    When player moves to (100, 197)
    And I stay at the shop for 5 seconds
    Then the shop at (100, 200) is bought: off my cart
    And the next shop should become the current target

  @navigation @auto-advance
  Scenario: Route recalculates after auto-complete
    Given I am navigating with 3 shops in my route
    When I auto-complete the first shop
    Then the route should have 2 remaining shops
    And the route polyline should update

  @navigation @auto-advance
  Scenario: Shows completion message when all shops done
    Given I am navigating with 1 shop remaining
    When I auto-complete the last shop
    Then I should see "Route complete! 🎉"

  # ============================================================================
  # Arriving: 5 seconds within 4 blocks (ADR-050)
  # ============================================================================
  # The clock is paused, so page time only moves when a step says so; a move
  # lands on the next poll of the map server's player list.

  @navigation @arrival
  Scenario: A stop is reached after 5 seconds within 4 blocks, not before
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    And the clock is paused
    When player moves to (100, 197) on the next poll
    And 4900 milliseconds pass
    Then the shop at (100, 200) is still in my cart
    When 100 milliseconds pass
    Then the shop at (100, 200) is bought: off my cart

  @navigation @arrival
  Scenario: Leaving the shop starts the 5 seconds over
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    And the clock is paused
    When player moves to (100, 197) on the next poll
    And 3 seconds pass
    And player moves to (100, 190) on the next poll
    And player moves to (100, 197) on the next poll
    And 4900 milliseconds pass
    Then the shop at (100, 200) is still in my cart
    When 100 milliseconds pass
    Then the shop at (100, 200) is bought: off my cart

  @navigation @arrival
  Scenario: 4 blocks from the shop is not at it
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    And the clock is paused
    When player moves to (100, 196) on the next poll
    And 6 seconds pass
    Then the shop at (100, 200) is still in my cart

  # ADR-050: a stop put back while standing at it stays open until the
  # player has left it once; then the 5 seconds count again
  @navigation @arrival
  Scenario: A shop I put back with Undo stays open while I stand at it, and is bought again after I leave
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    And the clock is paused
    When player moves to (100, 197) on the next poll
    And 5 seconds pass
    Then the shop at (100, 200) is bought: off my cart
    When I put that shop back with Undo
    And 6 seconds pass
    Then the shop at (100, 200) is still in my cart
    When player moves to (100, 190) on the next poll
    And player moves to (100, 197) on the next poll
    And 5 seconds pass
    Then the shop at (100, 200) is bought: off my cart

  # Nether (100, 50) is overworld (800, 400): the same place on the map, not the shop.
  # The poll that crosses a portal redraws the map and starts the 5 seconds.
  @navigation @arrival @nether
  Scenario: Only standing in the shop's world reaches it
    Given only the Blaze rod trade of the nether shop at (100, 50) is in my cart
    And I am navigating as "TestPlayer" at (0, 0)
    And the clock is paused
    When player moves to the overworld at (800, 400) on the next poll
    And 6 seconds pass
    Then the shop at (100, 50) is still in my cart
    When player goes through a portal to the nether at (100, 50) on the next poll
    And 4900 milliseconds pass
    Then the shop at (100, 50) is still in my cart
    When 100 milliseconds pass
    Then the shop at (100, 50) is bought: off my cart

  # The map server sends nothing while a player stands still
  @navigation @arrival
  Scenario: Standing still ticks the stop off when no new positions arrive
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    And the clock is paused
    When player moves to (100, 197) on the next poll
    And the map server stops sending positions
    And 5 seconds pass
    Then the shop at (100, 200) is bought: off my cart

  # ============================================================================
  # The map server down mid-route
  # ============================================================================

  # Unreachable, the feed has no players, as when the player is offline: where
  # they stand is unknown, so their last position buys nothing; once positions
  # come back the 5 seconds start over
  @navigation @arrival @error
  Scenario: While the map server can't be reached no stop is bought, and the 5 seconds start over when it is back
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    And the clock is paused
    When player moves to (100, 197) on the next poll
    And the map server can't be reached
    And 6 seconds pass
    Then I should see 'Player "TestPlayer" not found' in the distance display
    And the player marker stays at (100, 197)
    And the shop at (100, 200) is still in my cart
    When the connection is back
    And player moves to (100, 198) on the next poll
    Then the distance display should show "2 blocks"
    And I should not see "not found" in the distance display
    When 4900 milliseconds pass
    Then the shop at (100, 200) is still in my cart
    When 100 milliseconds pass
    Then the shop at (100, 200) is bought: off my cart

  # Unanswered polls are silence, like the stream's while nobody moves: the last
  # position holds, with nothing said about it, until positions come back
  @navigation @player-tracking @error
  Scenario: While the map server does not answer the last position holds, and following resumes when it answers again
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    And the clock is paused
    When player moves to (50, 100) on the next poll
    And the map server stops sending positions
    And the player API returns position (60, 120)
    And 10 seconds pass
    Then the distance display should show "112 blocks"
    And the player marker stays at (50, 100)
    When the connection is back
    And player moves to (60, 120) on the next poll
    Then the distance display should show "89 blocks"
    And the player marker should move to (60, 120)

  # ============================================================================
  # A shop data refresh mid-route
  # ============================================================================

  # A stop outlives its trade: the cart keeps a line as it was added (ADR-041).
  # A stop whose shop has none of the item left to sell (the trade is gone, its
  # stock ran out, or its chest is full, ADR-038) is marked sold out on the
  # route and on the map, and stays (cart/stop-availability.ts). A sold-out
  # trade leaves the search; one whose chest is full stays listed.
  @navigation @data-refresh @error
  Scenario Outline: A refresh that leaves the next stop's shop <state> marks the stop sold out
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    When <refresh>
    Then the stop at (100, 200) is marked sold out on the route and on the map
    And the shop at (100, 200) is still in my cart
    And the next shop is at (100, 200)
    When I close the cart
    And I choose the "Trades" tab
    Then the trades <listing>

    Examples:
      | state                   | refresh                                                              | listing                                       |
      | without the item        | a shop data refresh drops the trades of the shop at (100, 200)       | no longer list the shop at (100, 200)         |
      | sold out                | a shop data refresh leaves the shop at (100, 200) sold out           | no longer list the shop at (100, 200)         |
      | with a full chest       | a shop data refresh leaves the shop at (100, 200) with a full chest  | list the shop at (100, 200) with a full chest |

  # ============================================================================
  # Ticking a stop off by hand: it was bought
  # ============================================================================

  @navigation @manual-complete
  Scenario: A stop's dot buys it: it leaves the route, and Undo puts it back
    Given I am navigating with shops in my route
    When I click the dot for the first shop
    Then the stop leaves the route, and a toast says it was bought
    When I undo buying it
    Then the route has 2 stops again

  @navigation @manual-complete
  Scenario: A stop bought on the route leaves the Cart tab too
    Given I am navigating and have the cart dialog visible
    When I mark a shop as complete in the navigation dialog
    Then the Cart tab no longer lists it

  # ============================================================================
  # Route Recalculation
  # ============================================================================

  # From (0, 0) the Enchanted Items Shop at (50, 50) is nearest; from (700, 400) the
  # Far Overworld Shop at (800, 400) is: the order changes only if the route is planned again
  @navigation @recalculate
  Scenario: Route recalculates when player moves significantly
    Given I clear the cart and add the far shop first then the near shop
    And I am navigating as "TestPlayer" at (0, 0)
    And the route is optimized from (0, 0)
    And the next shop is at (50, 50)
    When player moves more than 10 blocks to (700, 400)
    Then the route should be recalculated from (700, 400)
    And the first stop on the nav map should be the far shop at (800, 400)

  @navigation @recalculate
  Scenario: Dotted line updates from player to next stop
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    Then a dotted green line should connect player to shop
    When player moves to (50, 100)
    Then the dotted line should update to new positions

  # ADR-011, ADR-065 §6: the marker glides to each new position; the line starts
  # where the marker is drawn, frame by frame, and stays the same line
  @navigation @recalculate
  Scenario: The dotted line starts at the player's marker while it glides
    Given I am navigating as "TestPlayer" at (0, 0)
    And the next shop is at (100, 200)
    And the clock is paused
    And I note the dotted line
    When player moves to (20, 30) on the next poll
    Then the dotted line should start at the player's marker in every frame while the marker glides
    When player moves to (40, 20) on the next poll
    Then the dotted line should start at the player's marker in every frame while the marker glides
    And the dotted line should be the one I noted

  # ============================================================================
  # Navigation Progress Persistence
  # ============================================================================

  @navigation @persistence
  Scenario: What I bought stays off the cart after a reload
    Given I buy the stop on the route by its dot
    When I reload the page
    Then my cart is still empty

  # Ticks this device kept before a ticked-off stop was bought
  @navigation @persistence
  Scenario: A stop ticked off before is bought when the page opens
    Given a stop of my cart was ticked off before this page opened
    Then that stop is bought: off my cart, with an Undo
  # ============================================================================
  # Route Optimization Display
  # ============================================================================

  @navigation @route-order
  Scenario: Nav map displays stops in nearest-first order not cart insertion order
    # Regression test for bug: polyline was drawn in getAllCartStops() insertion order,
    # not in the computeRoute() optimised order — so the "shortest path" looked longest.
    #
    # Setup: add the FAR shop first (800, 400), then the NEAR shop (50, 50).
    # Insertion order would put the far shop at index 0.
    # Optimised order (nearest-neighbour from origin 0,0) puts the near shop first.
    Given I clear the cart and add the far shop first then the near shop
    And player "TestPlayer" is in the overworld at (0, 0)
    And I start navigation as "TestPlayer"
    Then the first stop on the nav map should be the near shop at (50, 50)

  # The stop markers are kept by stop and updated in place (ADR-065): the
  # numbers follow the new order, and the stop I am on keeps the focus and its tooltip
  @navigation @route-order @keyboard
  Scenario: When the route order changes as I walk, the stop marker I am on by keyboard keeps the focus
    Given I clear the cart and add the far shop first then the near shop
    And I am navigating as "TestPlayer" at (0, 0)
    And the mode is manual
    When I move the keyboard focus to the stop marker at (50, 50)
    And the player moves to (900, 450)
    Then the stop marker at (50, 50) shows the number 2
    And it still has the focus and its tooltip

  # One origin for every view of the route: where the player is
  @navigation @route-order
  Scenario: While navigating, the Route tab lists the stops in the order the map numbers them
    Given I clear the cart and add the far shop first then the near shop
    And I am navigating as "TestPlayer" at (900, 450)
    Then the first stop on the nav map should be the far shop at (800, 400)
    And the cart's Route tab, opened while navigating, lists "Iron" first
