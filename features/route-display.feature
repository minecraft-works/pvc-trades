Feature: Route Display
  As a player planning a shopping trip
  I want to see my optimized route
  So that I know where to go and what to buy

  Background:
    Given the app is loaded with mock shop data

  # ============================================================================
  # Route Timeline
  # ============================================================================

  @route @timeline
  Scenario: Timeline shows all shops in order
    Given I have 3 items from different shops in my cart
    When I open the navigate tab
    Then I should see 3 stops in the timeline
    And they should be numbered 1, 2, 3

  # The timeline is redrawn in place: buying a stop by keyboard leaves the focus on the stop now in its place
  @route @timeline @keyboard
  Scenario: Buying a stop by keyboard keeps the focus in the route
    Given I have 3 items from different shops in my cart
    When I open the navigate tab
    And I press Enter on the first stop's dot
    Then I should see 2 stops in the timeline
    And the first stop's dot has the focus

  @route @timeline
  Scenario: Timeline shows item details
    Given I add a trade for "Diamond" quantity 5 to my cart
    When I open the navigate tab
    # What to hand over and what you get at the stop, in all: give → get
    Then the timeline should show "10× Emerald → 5× Diamond"

  @route @timeline
  Scenario: Timeline shows both coordinate systems
    Given I add an overworld shop at (800, 400) to my cart
    When I open the navigate tab
    Then I should see overworld coords "800, 400"
    And I should see nether equivalent "100, 50"

  @route @timeline
  Scenario: Nether shop shows nether coords primary
    Given I add a nether shop at (100, 50) to my cart
    When I open the navigate tab
    Then I should see nether coords "100, 50"
    And I should see overworld equivalent "800, 400"


  # ============================================================================
  # Copying the Route
  # ============================================================================

  @route @copy
  Scenario: Copying the route as one chat message
    Given the browser can use the clipboard
    And I add an overworld shop at (100, 200) to my cart
    And I add a nether shop at (100, 50) to my cart
    When I open the navigate tab
    And I copy the route as "Chat"
    Then I should see the message "Copied 2 stops"
    And the clipboard should hold "Route: 1) 1× Diamond → 1× Emerald from TestOwner at 100, 64, 200; 2) 4× Emerald → 2× Blaze rod from NetherCoordsOwner at 100, 64, 50 in the Nether"

  @route @copy
  Scenario: Copying the coordinates of the stops left after buying one
    Given the browser can use the clipboard
    And I add an overworld shop at (100, 200) to my cart
    And I add a nether shop at (100, 50) to my cart
    When I open the navigate tab
    And I buy the first stop by its dot
    And I copy the route as "Coordinates"
    Then I should see the message "Copied 1 stop"
    And the clipboard should hold "1. 4× Emerald → 2× Blaze rod — Nether Coords Shop (NetherCoordsOwner): 100 64 50 nether (overworld 800 400)"

  @route @copy
  Scenario: A route the browser won't copy shows selected, over the cart
    Given the browser refuses to copy
    And I add an overworld shop at (100, 200) to my cart
    And I add a nether shop at (100, 50) to my cart
    When I open the navigate tab
    And I copy the route as "Chat"
    Then the copy dialog should show "Route: 1) 1× Diamond → 1× Emerald from TestOwner at 100, 64, 200; 2) 4× Emerald → 2× Blaze rod from NetherCoordsOwner at 100, 64, 50 in the Nether", selected
    When I press "Escape"
    Then the copy dialog should be closed
    And the route's "Chat" copy button should have the focus

  # ============================================================================
  # Total Distance
  # ============================================================================

  @route @distance
  Scenario: Shows total route distance
    Given I have items from shops spread across the world
    When I open the navigate tab
    Then I should see the total distance in blocks
    And I should see the nether-equivalent distance

  @route @distance
  Scenario: Distance accounts for nether travel
    Given I have a shop at (0, 0) overworld
    And a shop at (0, 0) nether (equivalent to 0, 0 overworld)
    When I open the navigate tab
    Then the distance should be 0 blocks

  @route @distance
  Scenario: Distance updates when cart changes
    Given I have 2 items showing 500 blocks distance
    When I remove one item from the cart
    Then the distance should update to reflect shorter route

  # ============================================================================
  # Route Updates
  # ============================================================================

  @route @update
  Scenario: Route recalculates when item added
    Given I have 2 items in my cart with optimized route
    When I add a 3rd item closer to the start
    Then the route order may change
    And the distance should update

  @route @update
  Scenario: Route recalculates when item removed
    Given I have 3 items in my cart
    When I remove the middle item
    Then the route should have 2 items
    And the timeline should update

  @route @update
  Scenario: Route recalculates when quantity changes to zero
    Given I have 2 items in my cart
    When I decrease one item's quantity to zero
    And I close and reopen the cart
    Then the route should have 1 item

  # ============================================================================
  # Click Navigation
  # ============================================================================

  @route @click
  Scenario: Click timeline stop opens map (when not navigating)
    Given I am viewing the navigate tab
    And navigation is not active
    When I click on a shop stop
    Then the map dialog should open
    And it should be centered on that shop

  # The cart gives way to the stop's map and comes back as it was
  @route @click @keyboard
  Scenario: Closing a stop's map brings the cart back with the focus on that stop
    Given I have 3 items from different shops in my cart
    When I open the navigate tab
    And I press Enter on the last stop
    Then the map dialog should open
    When I go back in the browser
    Then the cart dialog is open again, the focus on the last stop

  @route @click
  Scenario: Clicking a route marker buys the stop: off the cart, the map stays open
    Given I am actively navigating
    When I click on a shop stop
    Then the cart is empty: the stop was bought
    And the map should stay open

  # Navigation starts again with what is left in the cart
  @route @click
  Scenario: Stops bought one after another stay off the cart
    Given I am actively navigating to 2 shops
    And I click the route marker of an open stop
    When I close and reopen the navigation dialog
    And I click the route marker of an open stop
    Then the cart is empty: the stop was bought
